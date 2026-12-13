import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';

function offlineHub(t: TestContext) {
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
    debounceWindowMs: 0,
  });
  t.after(async () => {
    await hub.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  hub.upsertBot({ botId: 'bot', dryRun: false });
  hub.bindExistingSession({ botId: 'bot', chatId: 'user', conversationType: 'direct', sessionId: 'dm' });
  return hub;
}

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
