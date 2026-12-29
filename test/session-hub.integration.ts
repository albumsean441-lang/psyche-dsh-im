import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { createCompanionImHttpHandler } from '../src/api/http-routes.ts';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { normalizeQqInboundMessage } from '../src/transports/qq-official.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { parseMediaConfig } from '../src/multimodal.ts';
import type { ImTransport, TransportSendResult, TransportSendTarget, TransportStatusSnapshot } from '../src/transports/interface.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import { QQ_OFFICIAL_CAPABILITIES, type CompanionInboundEnvelope, type OutboundSegment } from '../src/types.ts';

// Exercise the same compiled entry point that DSH loads from the Core package.
const coreDir = process.env.PSYCHE_CORE_DIR || resolve(import.meta.dirname, '../../dsh-companion-lab');
const { mountCompanionLab } = await import(pathToFileURL(resolve(coreDir, 'lib/index.js')).href);

class MockTransport implements ImTransport {
  readonly botId: string;
  readonly platform = 'qq_official' as const;
  readonly capabilities = QQ_OFFICIAL_CAPABILITIES;
  state: TransportStatusSnapshot['state'] = 'connected';
  readonly sentSegments: Array<{ target: TransportSendTarget; segment: OutboundSegment }> = [];
  readonly sentProactive: Array<{ target: Omit<TransportSendTarget, 'passiveMsgId'>; text: string }> = [];
  private readonly inboundListeners = new Set<(env: CompanionInboundEnvelope) => void>();
  private readonly statusListeners = new Set<(s: TransportStatusSnapshot) => void>();

  constructor(botId: string) {
    this.botId = botId;
  }

  getStatus(): TransportStatusSnapshot {
    return {
      botId: this.botId,
      platform: this.platform,
      state: this.state,
      lastError: null,
      lastConnectedAt: new Date().toISOString(),
      nonMentionGroupObserved: true,
    };
  }

  async start(): Promise<TransportStatusSnapshot> {
    this.state = 'connected';
    return this.getStatus();
  }

  async stop(): Promise<void> {
    this.state = 'idle';
  }

  async sendSegment(target: TransportSendTarget, segment: OutboundSegment): Promise<TransportSendResult> {
    this.sentSegments.push({ target, segment });
    return {
      ok: true,
      providerMessageId: `qq_msg_${this.sentSegments.length}`,
      usedPassiveWindow: Boolean(target.passiveMsgId),
    };
  }

  async sendProactiveText(target: Omit<TransportSendTarget, 'passiveMsgId'>, text: string): Promise<TransportSendResult> {
    this.sentProactive.push({ target, text });
    return {
      ok: true,
      providerMessageId: `qq_proactive_${this.sentProactive.length}`,
      usedPassiveWindow: false,
    };
  }

  receive(message: CompanionInboundEnvelope) {
    for (const listener of this.inboundListeners) listener(message);
  }

  onInbound(listener: (envelope: CompanionInboundEnvelope) => void): () => void {
    this.inboundListeners.add(listener);
    return () => this.inboundListeners.delete(listener);
  }

  onStatus(listener: (status: TransportStatusSnapshot) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }
}

test('CompanionSessionHub E2E with real psyche-core: Preset isolation, 0ms silent gate, debounce, echo prevention, interruption, sticker & Proactive Outbox', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cim-hub-e2e-'));
  const runtime = mountCompanionLab(
    {
      logger: { info() {}, warn() {}, error() {} },
      on() {
        return () => {};
      },
    },
    {
      dbPath: join(dir, 'psyche.sqlite3'),
      roleId: 'companion-e2e',
      apiServer: { enabled: false },
      sidecar: { enabled: false },
    },
  );

  const createdSessions: Array<{ sessionId: string; agentPreset: string; title?: string }> = [];
  const followups: Array<{ sessionId: string; message: any }> = [];
  const mockAgents = new Map<string, any>();

  const fakeDshCtx = {
    workspaceRegistry: {
      list: () => [{ id: 'ws_1', path: join(dir, 'workspace') }],
      create: async (p: string) => ({ id: 'ws_1', path: p }),
      archivedSessionIds: [],
    },
    agents: {
      get: (id: string) => mockAgents.get(id),
    },
    get(svc: string) {
      if (svc === 'sessionController') {
        return {
          create: async ({ agentPreset }: { workspaceId: string; agentPreset: string }) => {
            const sessionId = `sess_${createdSessions.length + 1}`;
            createdSessions.push({ sessionId, agentPreset });
            mockAgents.set(sessionId, {
              id: sessionId,
              followup: async (msg: any) => {
                followups.push({ sessionId, message: msg });
              },
            });
            return { sessionId };
          },
          rename: async ({ sessionId, title }: { sessionId: string; title: string }) => {
            const found = createdSessions.find((s) => s.sessionId === sessionId);
            if (found) found.title = title;
          },
          resolveAgent: async (sid: string) => ({ agent: mockAgents.get(sid) }),
        };
      }
      if (svc === 'workspaceRegistry') return this.workspaceRegistry;
      if (svc === 'agents') return this.agents;
      if (svc === 'attachments') {
        return {
          admitPromptContent: async (parts: any[]) =>
            parts.map((p, idx) =>
              p.type === 'image'
                ? {
                    type: 'image',
                    attachment: {
                      attachmentId: `att_test_${idx + 1}`,
                      mediaType: p.mediaType,
                      name: p.name,
                    },
                  }
                : p,
            ),
        };
      }
      return undefined;
    },
  };

  const store = new CompanionImStateStore(join(dir, 'im-data'));
  const media = new CompanionMediaPipeline(store);
  const sse = new CompanionSseBus(0);
  const mockTransport = new MockTransport('bot_1');
  const bridge = runtime.createBridgeService();

  const hub = new CompanionSessionHub({
    config: {
      dataDir: join(dir, 'im-data'),
      workspaceDir: join(dir, 'workspace'),
      ownerPresetId: 'companion-owner-private',
      socialPresetId: 'companion-social',
    },
    store,
    media,
    sse,
    dshCtx: fakeDshCtx,
    bridge,
    transportFactory: () => mockTransport,
    debounceWindowMs: 0,
    pacingScale: 0,
    mediaFetch: async () => new Response(JSON.stringify({ choices: [{ message: {
      content: JSON.stringify({ isSticker: true, shareable: true, tags: ['点赞'], confidence: 0.98 }),
    } }] })),
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  });

  try {
    hub.upsertBot({
      botId: 'bot_1',
      name: '小伴侣',
      platform: 'qq_official',
      appId: '102011111',
      appSecret: 'secret_abc',
      ownerOpenid: 'OWNER_1',
      groupPolicy: 'mention_only',
      allowProactive: true,
    });
    await hub.startBot('bot_1');
    assert.equal(runtime.imTransportConnected, true);

    // Upload a sticker for inline [表情:开心] delivery
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    media.saveStickerBuffer('开心', pngBytes, 'happy.png');

    // 1. Owner DM -> routes to `companion-owner-private` (full tools)
    await hub.handleInboundEnvelope({
      platform: 'qq_official',
      botId: 'bot_1',
      chatId: 'OWNER_1',
      conversationType: 'direct',
      senderId: 'OWNER_1',
      senderName: '主人',
      messageId: 'qq_in_owner_1',
      text: '今天辛苦啦',
      directMentioned: true,
      isOwner: true,
    });
    assert.equal(createdSessions.length, 1);
    assert.equal(createdSessions[0].agentPreset, 'companion-owner-private');
    assert.equal(followups.length, 1);
    const ownerSid = createdSessions[0].sessionId;

    // 2. Echo loop suppression: re-emitting our own IM-originated user/message must NOT duplicate timeline
    const tlCountBefore = store.getTimeline(ownerSid).length;
    hub.onSessionEvent(
      { id: ownerSid },
      {
        type: 'user/message',
        data: {
          id: followups[0].message.id,
          source: { kind: 'companion-im' },
          message: followups[0].message,
        },
      },
    );
    assert.equal(store.getTimeline(ownerSid).length, tlCountBefore);

    // 3. Assistant turn/end delivers text + sticker via passive msg_id window
    hub.onSessionEvent(
      { id: ownerSid },
      {
        type: 'assistant/message',
        data: {
          turn: 1,
          message: { content: [{ type: 'text', text: '辛苦啦！[表情:开心]' }] },
        },
      },
    );
    hub.onSessionEvent(
      { id: ownerSid },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    );
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(mockTransport.sentSegments.some((s) => s.segment.kind === 'text' && s.target.passiveMsgId === 'qq_in_owner_1'));
    assert.ok(mockTransport.sentSegments.some((s) => s.segment.kind === 'sticker' && s.segment.tag === '开心'));

    // 4. Non-owner Group non-@ message -> gated silently with ZERO followup calls and uses `companion-social`
    const followupsBeforeGroup = followups.length;
    const grpRes = await hub.handleInboundEnvelope({
      platform: 'qq_official',
      botId: 'bot_1',
      chatId: 'GROUP_1',
      conversationType: 'group',
      senderId: 'STRANGER_9',
      senderName: '路人甲',
      messageId: 'qq_in_grp_1',
      text: '哈哈哈哈',
      directMentioned: false,
      isOwner: false,
    });
    assert.equal(grpRes.entry?.status, 'skipped');
    assert.equal(followups.length, followupsBeforeGroup, 'Silent group gate must NOT wake main LLM');
    // A real transport callback may collect a sticker without bypassing the
    // existing mention-only gate or calling the main conversational model.
    const oldConfig = store.getMediaConfig();
    store.saveMediaConfig(parseMediaConfig(oldConfig, { visionModel: 'vision',
      chatUrl: 'https://test.invalid/chat', collectGroups: ['bot_1:group:GROUP_1'] }, ['bot_1:group:GROUP_1']));
    const image = media.saveMediaBuffer(Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'));
    mockTransport.receive({ platform: 'qq_official', botId: 'bot_1', chatId: 'GROUP_1',
      conversationType: 'group', senderId: 'STRANGER_9', messageId: 'inbound-sticker', text: '',
      directMentioned: false, attachments: [{ kind: 'image', localPath: image.localPath }] });
    await hub.stickers.idle();
    assert.equal(store.findStickerByTag('点赞', 'group')?.source, 'group');
    assert.equal(store.findStickerByTag('点赞', 'direct'), null);
    assert.equal(followups.length, followupsBeforeGroup);
    store.saveMediaConfig(oldConfig);
    const grpSession = createdSessions.find((s) => s.agentPreset === 'companion-social');
    assert.ok(grpSession, 'Group binding must use zero-tool companion-social preset');
    // Auto-learned alias from QQ senderName
    assert.equal(store.resolveAlias('qq_official', 'STRANGER_9')?.nickname, '路人甲');

    // 4b. Mentioning another group member (not bot) skips cleanly as `mentioned_other_member`
    const otherAtRes = await hub.handleInboundEnvelope({
      platform: 'qq_official',
      botId: 'bot_1',
      chatId: 'GROUP_1',
      conversationType: 'group',
      senderId: 'STRANGER_10',
      senderName: '测试成员甲',
      messageId: 'qq_in_grp_2',
      text: '@测试成员乙 晚上联机吗',
      directMentioned: false,
      mentionsOtherOnly: true,
      isOwner: false,
    });
    assert.equal(otherAtRes.entry?.status, 'skipped');
    assert.equal(otherAtRes.entry?.skipReason, 'mentioned_other_member');

    // 4c. Next @-mention in group injects skipped context `<dsh_im_context>` + canonical JSON `<dsh_im_source>` + native image block!
    const imgSaved = media.saveMediaBuffer(pngBytes, 'group_shot.png');
    await hub.handleInboundEnvelope({
      platform: 'qq_official',
      botId: 'bot_1',
      chatId: 'GROUP_1',
      conversationType: 'group',
      senderId: 'STRANGER_10',
      senderName: '测试成员甲',
      messageId: 'qq_in_grp_3',
      text: '帮我看看这张图',
      directMentioned: true,
      isOwner: false,
      attachments: [{ kind: 'image', localPath: imgSaved.localPath, mimeType: 'image/png', fileName: 'group_shot.png' }],
    });
    const lastFollowup = followups[followups.length - 1];
    assert.equal(lastFollowup.sessionId, grpSession!.sessionId);
    // Exercise the real HTTP handler and compiled Core bridge together.
    const server = createServer(createCompanionImHttpHandler(hub));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    try {
      const { port } = server.address() as { port: number };
      const request = async (action: string, data: Record<string, unknown> = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}/api/companion-im/session/group-trial`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: grpSession!.sessionId, layer: 'audience', action, ...data }),
        });
        return response.json() as Promise<any>;
      };
      assert.equal((await request('inspect', { sessionId: ownerSid })).ok, false);
      const base = await request('inspect');
      assert.equal(base.ok, true);
      const draft = { rule: { threshold: 0.7, daily: 12, interval: 180 }, hours: 1 };
      const preview = await request('preview', draft);
      assert.ok(preview.result.token);
      assert.equal((await request('apply', draft)).ok, false);
      const trial = await request('apply', { ...draft, token: preview.result.token });
      assert.deepEqual(trial.result.effective, draft.rule);
      const undo = await request('rollback', { revision: trial.result.revision });
      assert.deepEqual(undo.result.effective, base.result.effective);
      const schedule = { revision:base.result.reserveRevision, reserve:{mode:'observe', count:2} };
      const observed = await request('schedule',schedule);
      assert.equal(observed.ok,true);
      assert.deepEqual(observed.result.effective.reserve,schedule.reserve);
      assert.equal(observed.result.window.available,base.result.window.available);
      assert.equal((await request('schedule',schedule)).ok,false);
      assert.equal((await request('schedule',{...schedule,layer:'session',revision:observed.result.reserveRevision})).ok,false);
      const reset = await request('schedule',{revision:observed.result.reserveRevision,reserve:{mode:'off'}});
      assert.deepEqual(reset.result.effective,base.result.effective);
    } finally {
      await new Promise<void>(done => server.close(() => done()));
    }
    const textBlock = lastFollowup.message.content.find((b: any) => b.type === 'text');
    const imgBlock = lastFollowup.message.content.find((b: any) => b.type === 'image');
    assert.ok(textBlock?.text.includes('<dsh_im_source>{'), 'must emit canonical JSON dsh_im_source');
    assert.ok(textBlock?.text.includes('<dsh_im_context>'), 'must inject skipped group context');
    assert.ok(textBlock?.text.includes('测试成员甲: @测试成员乙 晚上联机吗'));
    assert.ok(
      imgBlock && imgBlock.attachment?.attachmentId === 'att_test_1' && !('data' in imgBlock),
      'must admit image through ctx.attachments.admitPromptContent with attachmentId (never raw base64)',
    );

    // 4d. Binding rename syncs DSH session title too
    const renamed = await hub.renameBinding('bot_1:group:GROUP_1', '开发测试群');
    if (bridge.recordGroupInteraction) {
      // An @-only group never submits these peer events to the model.
      const before = followups.length;
      const peer = (n: number, author: string, target: string, quote?: string) => normalizeQqInboundMessage({
        groupOpenid:'GROUP_1', senderId:author, senderIsBot:false, messageId:'peer_'+n, msgIdx:'p'+n,
        refMsgIdx:quote, timestamp:new Date(Date.now()+n).toISOString(), content:'<@'+target+'> 同群测试',
        mentions:[{member_openid:target}],
      }, 'bot_1', new Set(), '')!;
      mockTransport.receive(peer(1, 'A', 'B'));
      mockTransport.receive(peer(2, 'B', 'A', 'p1'));
      mockTransport.receive(peer(2, 'B', 'A', 'p1'));
      await new Promise(done => setImmediate(done));
      const counts = runtime.storage.connection.prepare('SELECT sum(mentions) AS m, sum(replies) AS r FROM group_peer_links').get();
      assert.equal(counts.m,1);
      assert.equal(counts.r,1);
      assert.equal(followups.length,before);
    }
    assert.equal(renamed?.title, '开发测试群');
    assert.equal(createdSessions.find((s) => s.sessionId === grpSession!.sessionId)?.title, '开发测试群');

    // 5. Real ③ Proactive Outbox Delivery via `psyche-core` -> `setOutboxTransport` -> `MockTransport`
    const sentBeforeOutbox = mockTransport.sentSegments.length + mockTransport.sentProactive.length;
    const receipt = bridge.enqueueProactiveTest({
      audienceId: 'im:qq:dm:OWNER_1',
      targetSessionId: ownerSid,
      text: '忙完了吗？记得喝点热水呀',
      producerKind: 'care_followup',
    });
    assert.ok(receipt.messageId);
    const flushed = await bridge.flushOutbox();
    assert.equal(flushed, 1);
    const sentAfterOutbox = mockTransport.sentSegments.length + mockTransport.sentProactive.length;
    assert.equal(sentAfterOutbox, sentBeforeOutbox + 1);
    const ownerTimeline = store.getTimeline(ownerSid);
    assert.ok(ownerTimeline.some((e) => e.source === 'proactive_outbox' && e.text.includes('记得喝点热水呀')));
    store.updateSettings({globalDryRun:true});
    const simulated=bridge.enqueueProactiveTest({audienceId:'im:qq:dm:OWNER_1',targetSessionId:ownerSid,text:'模拟搭话'});
    await bridge.flushOutbox();
    const simRow=runtime.storage.domain.getProactiveOutbox(simulated.messageId);
    assert.equal(simRow.deliveredAt,null);
    assert.equal(simRow.followupStatus,'none');
    assert.equal(simRow.status,'channel_ignored');
    if(bridge.supportsOutboxDryRun) assert.equal(JSON.parse(simRow.metadataJson).deliveryMode,'dry_run');
    assert.equal(store.getTimeline(ownerSid).at(-1)?.status,'dry_run');
    assert.equal(store.getTimeline(ownerSid).at(-1)?.bubbles[0].delivered,false);
    store.updateSettings({globalDryRun:false});
    const mismatch=bridge.enqueueProactiveTest({audienceId:'im:qq:group:GROUP_1',targetSessionId:ownerSid,text:'错误目标'});
    await bridge.flushOutbox();
    assert.equal(runtime.storage.domain.getProactiveOutbox(mismatch.messageId).status,'channel_gone');
    assert.equal(mockTransport.sentSegments.length+mockTransport.sentProactive.length,sentAfterOutbox);

    // 6. Mid-delivery interruption when a new inbound message arrives during paced multi-bubble sending
    const pacedHub = new CompanionSessionHub({
      config: hub.config,
      store,
      media,
      sse,
      dshCtx: fakeDshCtx,
      bridge,
      transportFactory: () => mockTransport,
      debounceWindowMs: 0,
      pacingScale: 1, // Keep real pacing delays so we can interrupt between bubbles!
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    await pacedHub.startBot('bot_1');
    const deliveryPromise = pacedHub.deliverAssistantReply(
      ownerSid,
      '今天下午开会的时候我一直在想你之前提到的那个重构方案，觉得拆成两个强耦合插件其实非常优雅。\n\n而且把腾讯官方机器人和前端会话气泡栏打通之后，平时在网页端就能直接看到情绪和主动搭话队列。\n\n对了，第三段本来我还想详细说说语音转码的细节，不过如果你突然插话我就应该立刻停下！',
      { deliverToQq: true },
    );
    await new Promise((r) => setTimeout(r, 35));
    // Simulate user interrupting mid-delivery
    await pacedHub.handleInboundEnvelope({
      platform: 'qq_official',
      botId: 'bot_1',
      chatId: 'OWNER_1',
      conversationType: 'direct',
      senderId: 'OWNER_1',
      text: '等等先别说！',
      directMentioned: true,
      isOwner: true,
    });
    const interruptedEntry = await deliveryPromise;
    assert.equal(interruptedEntry.status, 'interrupted');
    const snap = bridge.getSessionSnapshot(ownerSid);
    assert.equal(snap.lastDeliveryReceipt?.outcomeCode, 'DELIVERED_INTERRUPTED');
    assert.equal(snap.lastDeliveryReceipt?.deliveryMode, 'external');
    await hub.deliverAssistantReply(ownerSid, 'local-only', { deliverToQq: false });
    assert.equal(bridge.getSessionSnapshot(ownerSid).lastDeliveryReceipt?.deliveryMode, 'local');
    store.updateSettings({ globalDryRun: true });
    await hub.deliverAssistantReply(ownerSid, 'dry-run', { deliverToQq: true });
    assert.equal(bridge.getSessionSnapshot(ownerSid).lastDeliveryReceipt?.deliveryMode, 'dry_run');
    await pacedHub.dispose();
  } finally {
    await hub.dispose();
    assert.equal(runtime.imTransportConnected, null);
    await runtime.closeAsync();
    rmSync(dir, { recursive: true, force: true });
  }
});
