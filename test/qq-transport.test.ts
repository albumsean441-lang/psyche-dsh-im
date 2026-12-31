import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline, sniffMimeType } from '../src/transports/media-pipeline.ts';
import {
  classifyQqApiError,
  normalizeQqInboundMessage,
  QqOfficialTransport,
  QqQrLoginManager,
  type QqSdkBotLike,
} from '../src/transports/qq-official.ts';
import type { ImBotRecord } from '../src/types.ts';

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function makeBotRecord(overrides: Partial<ImBotRecord> = {}): ImBotRecord {
  const now = new Date().toISOString();
  return {
    botId: 'qq_test_1',
    name: '测试 QQ 机器人',
    platform: 'qq_official',
    enabled: true,
    dryRun: false,
    appId: '102099999',
    appSecret: 'super-secret-value-do-not-leak',
    ownerOpenid: 'OWNER_OPENID_001',
    groupPolicy: 'allow_interject',
    markdownEnabled: true,
    allowProactive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('normalizeQqInboundMessage handles C2C, group @mention, non-@ group, voice ASR and quotes', () => {
  const mentionIds = new Set<string>(['102099999']);

  // 1. Group @mention strips bot mention tag and sets directMentioned=true
  const groupAt = normalizeQqInboundMessage(
    {
      kind: 'group',
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      groupOpenid: 'GRP_001',
      senderId: 'USER_A',
      id: 'msg_g_1',
      content: '<@!BOT_SELF_ID> 晚上吃什么？',
      mentions: [{ id: 'BOT_SELF_ID', is_you: true }],
    },
    'qq_test_1',
    mentionIds,
    'OWNER_OPENID_001',
  );
  assert.ok(groupAt);
  assert.equal(groupAt.conversationType, 'group');
  assert.equal(groupAt.chatId, 'GRP_001');
  assert.equal(groupAt.directMentioned, true);
  assert.equal(groupAt.text, '晚上吃什么？');
  assert.equal(groupAt.isOwner, false);

  // 2. Non-@ group message preserves directMentioned=false
  const groupAmbient = normalizeQqInboundMessage(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      groupOpenid: 'GRP_001',
      senderId: 'USER_B',
      id: 'msg_g_2',
      content: '大家周末去哪玩',
      mentions: [],
    },
    'qq_test_1',
    mentionIds,
    'OWNER_OPENID_001',
  );
  assert.ok(groupAmbient);
  assert.equal(groupAmbient.directMentioned, false);

  // 3. C2C owner voice-only message uses native QQ asr_refer_text + quoted reference
  const dmVoice = normalizeQqInboundMessage(
    {
      kind: 'c2c',
      senderId: 'OWNER_OPENID_001',
      id: 'msg_dm_1',
      content: '',
      attachments: [{ content_type: 'audio/silk', filename: 'v.silk', asr_refer_text: '帮我查一下今天的日程' }],
      refMsgIdx: 'ref_99',
      msgElements: [{ content: '上次说的安排' }],
    },
    'qq_test_1',
    mentionIds,
    'OWNER_OPENID_001',
  );
  assert.ok(dmVoice);
  assert.equal(dmVoice.conversationType, 'direct');
  assert.equal(dmVoice.isOwner, true);
  assert.equal(dmVoice.directMentioned, true);
  assert.equal(dmVoice.text, '[语音转写] 帮我查一下今天的日程');
  assert.equal(dmVoice.replyToMessageId, 'ref_99');
  assert.equal(dmVoice.replyToText, '上次说的安排');

  // 4. Official SDK v1 fields: rawMsg.messageId, author.id/name, other-member @mention resolution, image placeholder strip
  const sdkGroupOtherMention = normalizeQqInboundMessage(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      groupOpenid: 'GRP_DEV',
      messageId: 'ROBOT1.0_real_msg_id_123',
      author: { id: 'USER_X', name: '测试成员甲', isBot: false },
      content: '<@USER_Y> 在吗',
      mentions: [{ id: 'USER_Y', nickname: '测试成员乙', is_you: false }],
    },
    'qq_test_1',
    mentionIds,
    'OWNER_OPENID_001',
  );
  assert.ok(sdkGroupOtherMention);
  assert.equal(sdkGroupOtherMention.messageId, 'ROBOT1.0_real_msg_id_123');
  assert.equal(sdkGroupOtherMention.senderName, '测试成员甲');
  assert.equal(sdkGroupOtherMention.directMentioned, false);
  assert.equal(sdkGroupOtherMention.mentionsOtherOnly, true);
  assert.equal(sdkGroupOtherMention.text, '@测试成员乙 在吗');

  const sdkImagePlaceholder = normalizeQqInboundMessage(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      groupOpenid: 'GRP_DEV',
      messageId: 'ROBOT1.0_img_1',
      author: { id: 'OWNER_OPENID_001', name: '测试用户' },
      content: '【表情: 未知表情】',
      attachments: [{ content_type: 'image/jpeg', filename: 'meme.jpg', url: 'https://gchat.qpic.cn/demo.jpg' }],
    },
    'qq_test_1',
    mentionIds,
    'OWNER_OPENID_001',
  );
  assert.ok(sdkImagePlaceholder);
  assert.equal(sdkImagePlaceholder.text, '');
  assert.equal(sdkImagePlaceholder.attachments?.[0]?.kind, 'image');
});

test('QqOfficialTransport enforces passive cap, Markdown 40034090 fallback, voice/image fallback and error classification', async () => {
  const dir = makeTempDir('cim-qq-tr-');
  try {
    const store = new CompanionImStateStore(dir);
    const media = new CompanionMediaPipeline(store);
    const sendCalls: any[] = [];
    const listeners = new Map<string, ((...a: any[]) => void)[]>();

    const fakeBot: QqSdkBotLike = {
      on(event, fn) {
        const list = listeners.get(event) ?? [];
        list.push(fn);
        listeners.set(event, list);
      },
      async start() {
        for (const fn of listeners.get('ready') ?? []) fn({ user: { id: 'BOT_UID' } });
      },
      stop() {},
      async sendText(target, text) {
        sendCalls.push({ kind: 'sendText', target, text });
        return { id: `m_${sendCalls.length}` };
      },
      async send(payload) {
        sendCalls.push({ kind: 'send', payload });
        // Simulate Tencent rejecting Markdown msgType=2 with bizCode 40034090
        if (payload.msgType === 2) {
          throw Object.assign(new Error('markdown permission denied'), { bizCode: 40034090 });
        }
        return { id: `m_${sendCalls.length}`, ext_info: { ref_idx: 'receipt_' + sendCalls.length } };
      },
      async sendImage() {
        throw new Error('upload blocked');
      },
      async sendVoice() {
        throw new Error('voice upload unsupported');
      },
    };

    const transport = new QqOfficialTransport({
      config: makeBotRecord({ markdownEnabled: true }),
      media,
      deps: { createBot: () => fakeBot },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });

    const status = await transport.start();
    assert.equal(status.state, 'connected');

    const receiptOnly = { conversationType:'group' as const, chatId:'G1', passiveMsgId:'source', requirePassiveImage:true };
    const jpeg = {kind:'image' as const, localPath:'test.jpg', delayMs:0, index:0};
    const failedImage = await transport.sendSegment(receiptOnly,jpeg);
    assert.equal(failedImage.ok,false);
    assert.equal(sendCalls.length,0); // never degrade this image into a placeholder text
    const exhausted = await transport.sendSegment({...receiptOnly,passiveRepliesUsed:5},jpeg);
    assert.equal(exhausted.errorCode,'proactive_refused');
    assert.equal(sendCalls.length,0);
    assert.deepEqual((transport as any).receiptKeys({message:{id:'uploaded',ext_info:{ref_idx:'quoted'}}}),
      {providerMessageId:'uploaded',providerQuoteId:'quoted'});

    // 1. Markdown rejected (40034090) automatically degrades to plain msgType=0 with incremented msg_seq
    const r1 = await transport.sendSegment(
      { conversationType: 'direct', chatId: 'U1', passiveMsgId: 'in_1', passiveRepliesUsed: 0, preferMarkdown: true },
      { kind: 'text', index: 0, text: '**你好**', delayMs: 0 },
    );
    assert.equal(r1.ok, true);
    assert.equal(r1.degradedToText, true);
    assert.equal(r1.usedPassiveWindow, true);
    assert.equal(r1.providerMessageId,'m_2');
    assert.equal(r1.providerQuoteId,'receipt_2');
    assert.equal((transport as any).receiptKeys({refIdx:'index-only'}).providerQuoteId,'index-only');
    assert.equal((transport as any).receiptKeys({id:'passive'}).providerQuoteId,null);
    assert.equal(sendCalls.length, 2);
    assert.equal(sendCalls[0].payload.msgType, 2);
    assert.equal(sendCalls[1].payload.msgType, 0);
    assert.equal(sendCalls[1].payload.target.msgId, 'in_1');

    const start = sendCalls.length;
    assert.equal(await transport.sendGroupCommand('G1', 'ask', 'peer', '/tq 杭州'), false);
    assert.equal(await transport.sendGroupCommand('G1', 'ask', 'BOT_UID', '/help'), false);
    assert.equal(await transport.sendGroupCommand('G1', 'ask', 'unsafe"', '/help'), false);
    assert.equal(sendCalls.length, start + 1);
    assert.deepEqual(sendCalls[start].payload.target, { scope: 'group', targetId: 'G1', msgId: 'ask' });
    assert.equal(sendCalls[start].payload.markdown.content, '<qqbot-at-user id="peer" /> /tq 杭州');
    await transport.sendSegment({ conversationType: 'group', chatId: 'G1', passiveMsgId: 'in_2' },
      { kind: 'text', index: 0, text: '<qqbot-at-user id="peer" /> <@!peer> @everyone', delayMs: 0 });
    assert.doesNotMatch(sendCalls[start + 1].payload.markdown.content, /<|@everyone/);
    assert.doesNotMatch(sendCalls[start + 2].payload.content, /<|@everyone/);

    // 2. Passive cap exhausted (C2C max 4) drops msgId automatically (switches to proactive)
    const r2 = await transport.sendSegment(
      { conversationType: 'direct', chatId: 'U1', passiveMsgId: 'in_1', passiveRepliesUsed: 4, preferMarkdown: false },
      { kind: 'text', index: 4, text: '第五条消息', delayMs: 0 },
    );
    assert.equal(r2.ok, true);
    assert.equal(r2.usedPassiveWindow, false);
    assert.equal(sendCalls[sendCalls.length - 1].payload.target.msgId, undefined);

    // 3. Sticker & Voice failures degrade cleanly to text without losing reply
    const r3 = await transport.sendSegment(
      { conversationType: 'group', chatId: 'G1', passiveMsgId: 'in_g', passiveRepliesUsed: 0 },
      { kind: 'sticker', index: 0, tag: '摸摸', localPath: '/nonexistent.png', delayMs: 0 },
    );
    assert.equal(r3.ok, true);
    assert.equal(r3.degradedToText, true);
    assert.equal(sendCalls[sendCalls.length - 1].payload.content, '[表情:摸摸]');

    const r4 = await transport.sendSegment(
      { conversationType: 'direct', chatId: 'U1', passiveMsgId: 'in_1', passiveRepliesUsed: 1 },
      { kind: 'voice', index: 0, text: '晚安啦', delayMs: 0 },
    );
    assert.equal(r4.ok, true);
    assert.equal(r4.degradedToText, true);
    assert.equal(sendCalls[sendCalls.length - 1].payload.content, '晚安啦');

    const before = sendCalls.length;
    const dual = await transport.sendSegment(
      { conversationType: 'direct', chatId: 'U1', passiveMsgId: 'in_1', passiveRepliesUsed: 2 },
      { kind: 'voice', index: 1, text: '已经发送的文字', delayMs: 0, textAlreadySent: true,
        audioBase64: Buffer.from('#!SILK_V3 mock audio').toString('base64'), mimeType: 'audio/silk' },
    );
    assert.equal(dual.ok, false);
    assert.equal(sendCalls.length, before, 'an optional voice failure never repeats text');

    // 4. Error classification covers quota, rate limit, proactive refusal
    assert.equal(classifyQqApiError({ bizCode: 40093002, message: 'quota' }).code, 'quota_exhausted');
    assert.equal(classifyQqApiError({ httpStatus: 429, message: 'Too Many Requests' }).code, 'rate_limited');
    assert.equal(classifyQqApiError({ bizCode: 40054005, message: 'refused' }).code, 'proactive_refused');

    await transport.stop();
    assert.equal(transport.getStatus().state, 'idle');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('QqQrLoginManager drives QR lifecycle and persists credentials', async () => {
  const saved: any[] = [];
  const statuses: string[] = [];
  let sawQrDataUrl = false;
  const qr = new QqQrLoginManager({
    deps: {
      renderQrDataUrl: async (url) => `data:image/png;base64,${Buffer.from(url).toString('base64')}`,
      startQrConnect: (cb) => {
        cb.onQrDisplayed?.('https://q.qq.com/qr/test123');
        setTimeout(() => cb.onScanned?.(), 15);
        setTimeout(
          () => cb.onSuccess([{ appId: '102088888', appSecret: 'sec_qr_999', userOpenid: 'SCANNER_OPENID_1' }]),
          35,
        );
        return () => {};
      },
    },
    onCredentialsReady: async (cred) => {
      saved.push(cred);
      return makeBotRecord({ botId: 'qq_qr_1', appId: cred.appId, appSecret: cred.appSecret, name: cred.botName || 'Bot' });
    },
    onUpdate: (snap) => {
      statuses.push(snap.status);
      if (snap.status === 'waiting_scan' && snap.qrDataUrl?.startsWith('data:image/png;base64,')) {
        sawQrDataUrl = true;
      }
    },
  });

  await qr.start();
  await new Promise((r) => setTimeout(r, 80));
  const cur = qr.getCurrent();
  assert.ok(cur);
  assert.equal(cur.status, 'success');
  assert.equal(cur.appId, '102088888');
  assert.equal(sawQrDataUrl, true);
  assert.equal(cur.qrDataUrl, null, 'qrDataUrl should be cleared after success to keep bootstrap slim');
  assert.equal(saved.length, 1);
  assert.ok(statuses.includes('waiting_scan'));
  assert.ok(statuses.includes('scanned'));
  assert.ok(statuses.includes('success'));
});

test('CompanionMediaPipeline sniffs MIME types, stores stickers, and blocks path traversal', () => {
  const dir = makeTempDir('cim-media-');
  try {
    const store = new CompanionImStateStore(dir);
    const media = new CompanionMediaPipeline(store);
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    assert.equal(sniffMimeType(pngBuf), 'image/png');
    assert.equal(sniffMimeType(Buffer.from('#!SILK_V3_payload')), 'audio/silk');

    const stk = media.saveStickerBuffer('开心', pngBuf, 'happy.png');
    assert.equal(stk.tag, '开心');
    assert.ok(media.resolveAssetFile('stickers', stk.fileName));
    assert.equal(media.resolveAssetFile('stickers', '../state.json'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
