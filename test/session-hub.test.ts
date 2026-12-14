import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import type { CompanionInboundEnvelope } from '../src/types.ts';

function offlineHub(t: TestContext, debounceWindowMs = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'cim-offline-'));
  const store = new CompanionImStateStore(dir);
  const hub = new CompanionSessionHub({
    config: {
      dataDir: dir,
      workspaceDir: join(dir, 'workspace'),
      ownerPresetId: 'companion-owner-private',
      socialPresetId: 'companion-social',
    },
    store,
    media: new CompanionMediaPipeline(store),
    sse: new CompanionSseBus(0),
    bridge: null,
    pacingScale: 0,
    debounceWindowMs,
  });
  t.after(async () => {
    await hub.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  hub.upsertBot({ botId: 'bot', dryRun: false });
  hub.bindExistingSession({ botId: 'bot', chatId: 'user', conversationType: 'direct', sessionId: 'dm' });
  return hub;
}

test('only consecutive fragments from the same group sender share text, images and addressing', async t => {
  const hub = offlineHub(t, 30);
  hub.store.updateSettings({ globalEnabled: true });
  const received: CompanionInboundEnvelope[] = [];
  const h = hub as any;
  h.processInboundBurst = async (_: string, parts: CompanionInboundEnvelope[]) => {
    if (parts[0].text === 'first') await new Promise(resolve => setTimeout(resolve, 20));
    received.push(h.mergeBurst(parts));
  };
  const send = (senderId: string, text: string, extra: Partial<CompanionInboundEnvelope> = {}) =>
    hub.handleInboundEnvelope({ botId: 'bot', conversationType: 'group', platform: 'qq_official',
      chatId: 'room', senderId, directMentioned: false, text, ...extra });
  await send('a', 'first', { directMentioned: true, isOwner: true, replyToMessageId: 'q1',
    attachments: [{kind: 'image', url: 'https://example.invalid/a.png'}] });
  await send('a', 'second', { isOwner: true });
  await send('b', 'third');
  await send('a', 'fourth', { replyToMessageId: 'q2' });
  await send('a', 'fifth', { replyToMessageId: 'q3' });
  await new Promise(resolve => setTimeout(resolve, 80));
  await Promise.all(h.inboundTails.values());
  assert.deepEqual(received.map(e => [e.senderId, e.text, !!e.isOwner, e.directMentioned, e.replyToMessageId,
    e.attachments?.length ?? 0]), [
    ['a', 'first\nsecond', true, true, 'q1', 1], ['b', 'third', false, false, undefined, 0],
    ['a', 'fourth', false, false, 'q2', 0], ['a', 'fifth', false, false, 'q3', 0],
  ]);
  assert.equal(h.pendingBursts.size, 0);
});

test('offline QQ delivery never acknowledges an operator message or assistant reply', async (t) => {
  const hub = offlineHub(t);
  const direct = await hub.sendFromFrontendIm({ sessionId: 'dm', mode: 'direct_qq', text: '测试消息' });
  assert.equal(direct.ok, false);
  assert.equal(direct.entry?.status, 'failed');
  assert.equal(direct.entry?.bubbles[0].delivered, false);
  const reply = await hub.deliverAssistantReply('dm', '测试回复');
  assert.equal(reply.status, 'failed');
  assert.equal(reply.bubbles[0].delivered, false);
  assert.ok(reply.errorText);
  assert.deepEqual(hub.store.getTimeline('dm').map((entry) => entry.status), ['failed', 'failed']);
});

test('local-only and dry-run delivery still work without a QQ connection', async (t) => {
  const hub = offlineHub(t);
  const local = await hub.deliverAssistantReply('dm', '仅本地显示', { deliverToQq: false });
  assert.equal(local.status, 'sent');
  hub.store.updateSettings({ globalDryRun: true });
  const dry = await hub.deliverAssistantReply('dm', '试运行');
  assert.equal(dry.status, 'dry_run');
  const direct = await hub.sendFromFrontendIm({ sessionId: 'dm', mode: 'direct_qq', text: '试运行' });
  assert.equal(direct.entry?.status, 'dry_run');
});
