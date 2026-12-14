import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { normalizeQqInboundMessage } from '../src/transports/qq-official.ts';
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

test('a peer-only correction only retires the same person’s unaddressed question', async t => {
  const hub = offlineHub(t, 100);
  hub.store.updateSettings({ globalEnabled: true });
  hub.bindExistingSession({ botId: 'bot', chatId: 'room', conversationType: 'group', sessionId: 'g' });
  const seen: string[] = [];
  const h = hub as any;
  h.processInboundBurst = async (_: string, parts: CompanionInboundEnvelope[]) => { seen.push(h.mergeBurst(parts).text); };
  const send = (from: string, content: string) => hub.handleInboundEnvelope(normalizeQqInboundMessage({
    kind: 'group', groupOpenid: 'room', author: {id:from}, content
  }, 'bot', new Set(['bot']), '')!);
  await send('a','question'); await send('a','<@b>');
  assert.deepEqual(seen, []);
  await send('a','<@bot> direct'); await send('a','<@b>');
  await send('a','different sender'); await send('c','<@b>');
  await send('a','first'); await send('a','<@b> new topic');
  await send('','unknown1'); await send('','unknown2'); await send('c','<@b>');
  assert.deepEqual(seen, ['direct','different sender','first','unknown1','unknown2']);
  assert.equal(normalizeQqInboundMessage({kind:'group',groupOpenid:'room',content:'unknown'}, 'bot',new Set(),'')?.senderId, '');
});

test('a late peer mention cancels a gate already running without submitting a reply', async t => {
  const hub = offlineHub(t);
  hub.store.updateSettings({globalEnabled:true});
  hub.bindExistingSession({botId:'bot',chatId:'room',conversationType:'group',sessionId:'g'});
  const h = hub as any;
  let notify!: () => void, resume!: () => void;
  const started = new Promise<void>(resolve => {notify=resolve;});
  const release = new Promise<void>(resolve => {resume=resolve;});
  let submissions = 0;
  h.attachBridgeIfReady = () => {};
  h.explicitBridge = {ensureImScopeBound(){}, async evaluateInbound(){
    notify(); await release; return {shouldEnter:true};
  }};
  h.submitInboundToDsh = async () => {submissions++;};
  const send = (content:string) => hub.handleInboundEnvelope(normalizeQqInboundMessage({
    kind:'group',groupOpenid:'room',author:{id:'a'},content
  },'bot',new Set(['bot']),'')!);
  const pending=send('明天几点出发？');
  await started;
  const correction=send('<@b>');
  resume();
  const [result]=await Promise.all([pending,correction]);
  assert.equal(result.entry?.skipReason,'mentioned_other_member');
  assert.equal(submissions,0);
});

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
