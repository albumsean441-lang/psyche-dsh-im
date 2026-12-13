import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCompanionImHttpHandler } from '../src/api/http-routes.ts';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';

test('HTTP & SSE routes redact secrets, manage bots/aliases/stickers, send IM messages, and stream SSE', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cim-http-'));
  const store = new CompanionImStateStore(join(dir, 'data'));
  const media = new CompanionMediaPipeline(store);
  const sse = new CompanionSseBus(0);
  const hub = new CompanionSessionHub({
    config: {
      dataDir: join(dir, 'data'),
      workspaceDir: join(dir, 'workspace'),
      ownerPresetId: 'companion-owner-private',
      socialPresetId: 'companion-social',
    },
    store,
    media,
    sse,
    bridge: null,
    debounceWindowMs: 0,
    pacingScale: 0,
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  });

  const handler = createCompanionImHttpHandler(hub);
  const server: Server = createServer((req, res) => {
    void handler(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api/companion-im`;

  try {
    // 1. Health endpoint
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.plugin, 'dsh-companion-im');

    // 2. Create bot -> appSecret MUST NEVER leak in API response
    const botRes = await fetch(`${baseUrl}/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botId: 'qq_main',
        name: '官方小助手',
        appId: '102077777',
        appSecret: 'TOP_SECRET_QQ_CREDENTIAL',
        dryRun: true,
        groupPolicy: 'mention_only',
      }),
    }).then((r) => r.json());
    assert.equal(botRes.ok, true);
    assert.equal(botRes.bot.appSecretSet, true);
    assert.equal('appSecret' in botRes.bot, false);
    assert.equal(JSON.stringify(botRes).includes('TOP_SECRET_QQ_CREDENTIAL'), false);

    // A partial update from the bot card must keep the existing group policy.
    const saved = await fetch(`${baseUrl}/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: 'qq_main', markdownEnabled: true }),
    }).then((r) => r.json());
    assert.equal(saved.bot.groupPolicy, 'mention_only');
    assert.equal(saved.bot.markdownEnabled, true);
    assert.equal(saved.bot.appSecretSet, true);

    // 3. Upload sticker & fetch asset over HTTP
    const tinyPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]).toString('base64');
    const stkRes = await fetch(`${baseUrl}/stickers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag: '比心', dataBase64: tinyPng, fileName: 'heart.png' }),
    }).then((r) => r.json());
    assert.equal(stkRes.ok, true);
    assert.equal(stkRes.sticker.tag, '比心');

    const assetResp = await fetch(`http://127.0.0.1:${addr.port}${stkRes.sticker.assetUrl}`);
    assert.equal(assetResp.status, 200);
    assert.equal(assetResp.headers.get('content-type'), 'image/png');

    // Path traversal blocked
    const badAsset = await fetch(`${baseUrl}/assets/stickers/..%2Fstate.json`);
    assert.equal(badAsset.status, 404);

    // 4. Bind session & listen on SSE while posting a direct message
    const bindRes = await fetch(`${baseUrl}/session/bind`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess_http_1',
        botId: 'qq_main',
        conversationType: 'direct',
        chatId: 'USER_OPENID_88',
        title: '测试好友',
      }),
    }).then((r) => r.json());
    assert.equal(bindRes.ok, true);

    const abortSse = new AbortController();
    const sseResp = await fetch(`${baseUrl}/events?sessionId=sess_http_1`, { signal: abortSse.signal });
    assert.equal(sseResp.status, 200);
    assert.ok(sseResp.headers.get('content-type')?.includes('text/event-stream'));
    const reader = sseResp.body!.getReader();
    const firstChunk = await reader.read();
    const firstText = new TextDecoder().decode(firstChunk.value);
    assert.ok(firstText.includes('event: connected'));

    // Send direct message from frontend IM -> should broadcast over SSE
    const sendRes = await fetch(`${baseUrl}/session/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess_http_1',
        mode: 'direct_qq',
        text: '你好，从前端 IM 发出的测试消息！',
      }),
    }).then((r) => r.json());
    assert.equal(sendRes.ok, true);
    assert.equal(sendRes.entry.status, 'dry_run');

    const secondChunk = await reader.read();
    const secondText = new TextDecoder().decode(secondChunk.value);
    assert.ok(secondText.includes('event: timeline_entry'));
    assert.ok(secondText.includes('从前端 IM 发出的测试消息'));
    abortSse.abort();

    // 5. Bootstrap payload omits secrets and lists bindings & stickers
    const boot = await fetch(`${baseUrl}/bootstrap`).then((r) => r.json());
    assert.equal(boot.ok, true);
    assert.equal(boot.bots.length, 1);
    assert.equal(boot.bindings.length, 1);
    assert.equal(boot.stickers.length, 1);
    assert.equal(JSON.stringify(boot).includes('TOP_SECRET_QQ_CREDENTIAL'), false);
  } finally {
    await hub.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});
