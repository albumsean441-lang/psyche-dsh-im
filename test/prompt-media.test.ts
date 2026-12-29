import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import { normalizeQqInboundMessage } from '../src/transports/qq-official.ts';
import type { CompanionInboundEnvelope, ImTimelineEntry } from '../src/types.ts';

function setup(t: TestContext, limits = {}, disabled = false, bridge: any = null) {
  const dir = mkdtempSync(join(tmpdir(), 'cim-context-'));
  const store = new CompanionImStateStore(dir);
  const media = new CompanionMediaPipeline(store);
  const prompts: any[][] = [];
  const warnings: string[] = [];
  const capture = async (m: any) => prompts.push(m.content);
  const agent = { followup: capture, steer: capture };
  const service = {
    imageLimits: limits,
    async admitPromptContent(parts: any[]) {
      return parts.map(p => {
        const bytes = Buffer.from(p.data, 'base64');
        if (bytes[4] === 99) throw Object.assign(new Error('private diagnostic'), { code: 'INVALID_IMAGE' });
        return { type: 'image', attachment: { attachmentId: 'image-' + bytes[4], mediaType: p.mediaType } };
      });
    },
  };
  const hub = new CompanionSessionHub({
    config: { dataDir: dir, workspaceDir: dir, ownerPresetId: 'owner', socialPresetId: 'social' },
    store, media, sse: new CompanionSseBus(0), debounceWindowMs: 0, bridge,
    dshCtx: { get: name => name === 'agents' ? { get: () => agent } : name === 'attachments' && !disabled ? service : undefined },
    logger: { warn: s => warnings.push(s) },
  });
  t.after(async () => {
    await hub.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  hub.upsertBot({ botId: 'bot', groupPolicy: 'mention_only' });
  const binding = hub.bindExistingSession({ sessionId: 's', botId: 'bot', conversationType: 'group', chatId: 'g' });
  const now = Date.parse('2026-01-01T10:32:00+08:00');
  function pic(id: number, bytes = 8) {
    const buf = Buffer.alloc(bytes);
    buf.set([0xff, 0xd8, 0xff, 0, id]);
    const saved = media.saveMediaBuffer(buf, 'demo.jpg');
    return { kind: 'image' as const, localPath: saved.localPath, mimeType: 'image/png' };
  }
  const incoming = (options: Partial<CompanionInboundEnvelope> = {}, seconds = 0) =>
    hub.handleInboundEnvelope({
      platform: 'qq_official', botId: 'bot', chatId: 'g', conversationType: 'group',
      senderId: 'member', senderName: '甲', text: '', directMentioned: false,
      receivedAtIso: new Date(now + seconds * 1000).toISOString(), ...options,
    });
  async function ask(text: string, options: Partial<CompanionInboundEnvelope> = {}) {
    await incoming({ text, directMentioned: true, ...options });
    const content = prompts.at(-1)!;
    assert.ok(content?.[0].text.includes('<dsh_im_source>'));
    assert.ok(content.slice(1).every(p => p.attachment?.attachmentId && !('data' in p)));
    return { text: content[0].text as string, ids: content.slice(1).map(p => p.attachment.attachmentId) };
  }
  return { store, binding, media, warnings, prompts, pic, incoming, ask, service, hub };
}

test('an IM gate can narrow spontaneous prompt material without losing the current upload or expanding classifier history', async t=>{
  const calls:any[]=[];
  const stub={
    subscribeEvents:()=>()=>{},setOutboxTransport:()=>()=>{},ensureImScopeBound:()=>{},
    async evaluateInbound(p:any){
      calls.push(p);
      return {shouldEnter:true,directMentioned:p.envelope.directMentioned,
        ambientFocus:p.envelope.text==='好耶！'?'current':'same_speaker'};
    },
  };
  const {incoming,pic,hub,ask}=setup(t,{},false,stub);
  for(let n=12;n>1;n--)await incoming({senderId:'another',text:'无关讨论'+n},-n);
  await incoming({senderId:'another',attachments:[pic(21)]},-1);
  hub.upsertBot({botId:'bot',groupPolicy:'allow_interject'});
  const cheer=await ask('好耶！',{directMentioned:false});
  assert.equal(calls[0].recentTurns.length,7);
  assert.ok(calls[0].recentTurns.every((line:string)=>line.startsWith('speaker2: ')));
  assert.equal(calls[0].groupHistory.length,12);
  assert.equal(calls[0].groupHistory.at(-1).speaker,2);
  assert.equal(calls[0].groupHistory.at(-1).image,true);
  assert.deepEqual(cheer.ids,[]);
  assert.doesNotMatch(cheer.text,/无关讨论|图片未附/);
  const own=await ask('我刚拍的',{directMentioned:false,attachments:[pic(22)]});
  assert.deepEqual(own.ids,['image-22']);
  assert.doesNotMatch(own.text,/无关讨论/);
  const direct=await ask('这张图拍的是什么？');
  assert.ok(direct.ids.includes('image-21'));
});

test('a Core exception does not grant spontaneous entry, explicit requests still work', async t=>{
  const stub={subscribeEvents:()=>()=>{},setOutboxTransport:()=>()=>{},ensureImScopeBound:()=>{},
    async evaluateInbound(){throw new Error('gate offline');}};
  const {incoming,hub,ask,prompts}=setup(t,{},false,stub);
  hub.upsertBot({botId:'bot',groupPolicy:'allow_interject'});
  const row=await incoming({text:'好耶！'});
  assert.equal(row.entry?.skipReason,'group_decision_unavailable');
  assert.equal(prompts.length,0);
  await ask('帮我看一下这段话');
  assert.equal(prompts.length,1);
});

test('ambient refs are revalidated, scoped and evicted without changing image numbers',async t=>{
  const {service,pic,incoming,ask}=setup(t);
  const svc=service as any;
  const original=service.admitPromptContent;
  let saves=0,checks=0,missing=false;
  svc.readImage=async(ref:any)=>{checks++;if(missing)throw Error('collected');return {ref};};
  svc.admitPromptContent=async(parts:any[])=>{
    if(parts[0].attachment){assert.equal(parts[0].encodedBytes,8);return parts;}
    saves++;return original(parts);
  };
  const picture=pic(1);
  await incoming({attachments:[picture],messageIndex:'42'},-3);
  const a=await ask('大家的图片呢？'), b=await ask('大家的图片呢？');
  assert.deepEqual(a.ids,['image-1']);assert.deepEqual(b.ids,a.ids);
  assert.deepEqual([saves,checks],[1,1]);
  missing=true;
  assert.deepEqual((await ask('大家的图片呢？')).ids,a.ids);
  assert.deepEqual([saves,checks],[2,2]);
  missing=false;
  await ask('看看引用',{replyToMessageId:'42'});
  await ask('我之前发的那张图');
  assert.deepEqual([saves,checks],[4,2]);
  svc.imageLimits.maxMessageImageBytes=7;
  assert.deepEqual((await ask('大家的图片呢？')).ids,[]);
  svc.imageLimits.maxMessageImageBytes=1024;
  assert.deepEqual((await ask('大家的图片呢？')).ids,a.ids);
  assert.equal(saves,5);
  const {AmbientImageCache}=await import('../src/hub/prompt-media.ts');
  let clock=0;const cache=new AmbientImageCache(()=>clock);
  const use=(room:string,id:number)=>cache.admit(room,svc,'test'+id,Buffer.alloc(8,id),'image/jpeg','p.jpg');
  await use('room',1);await use('room',1);
  await use('other',1);
  assert.deepEqual([saves,checks],[7,3]);
  clock=600001;await use('room',1);
  assert.equal(saves,8);
  for(let i=2;i<=5;i++)await use('room',i);
  await use('room',1);
  assert.equal(saves,13);
});

test('a personal image follow-up keeps the speaker, a group question keeps the group', async t => {
  const { pic, incoming, ask } = setup(t);
  for (let n = 1; n <= 4; n++) {
    await incoming({ senderId: n === 1 ? 'member' : 'id' + n, messageIndex: String(n), attachments: [pic(n)] }, -15 + n);
  }
  assert.deepEqual((await ask('我刚发的那张图里是什么？')).ids, ['image-1']);
  assert.deepEqual((await ask('我刚发的图片呢？', { senderId: 'different' })).ids, []);
  assert.deepEqual((await ask('我刚发的那张图', { replyToMessageId: '3' })).ids, ['image-3']);
  assert.deepEqual((await ask('对比一下大家发的图片')).ids, ['image-4','image-3','image-2']);
});

test('a personal follow-up can recover a previously admitted image without replaying it on unrelated turns', async t => {
  const { store, pic, incoming, ask } = setup(t);
  await incoming({ attachments: [pic(1)] }, -60);
  const { entry } = await incoming({ directMentioned: true, attachments: [pic(2)] }, -30);
  assert.equal(entry?.status, 'sent');
  store.appendTimeline({ ...entry!, id: 'response', direction: 'outbound', bubbles: [], text: 'ok' });
  await incoming({ senderId: 'someone-else', attachments: [pic(3)] }, -10);
  assert.deepEqual((await ask('我刚发的那张图呢？')).ids, ['image-2']);
  assert.deepEqual((await ask('好的')).ids, ['image-3']);
});

test('three silent QQ images become real, attributed DSH attachments on the next turn', async t => {
  const { prompts, pic, incoming, ask } = setup(t);
  for (let n = 1; n <= 3; n++) {
    const res = await incoming({ senderId: 'id' + n, senderName: '成员' + n, attachments: [pic(n)] }, -100 + n);
    assert.equal(res.entry?.status, 'skipped');
  }
  assert.equal(prompts.length, 0);
  const r = await ask('看看刚刚大家发的');
  assert.deepEqual(r.ids, ['image-3', 'image-2', 'image-1']);
  assert.match(r.text, /成员1: \[图3\].*成员2: \[图2\].*成员3: \[图1\]/s);
});

test('an explicit picture follow-up can cross one reply, ordinary chat cannot', async t => {
  const { store, pic, incoming, ask } = setup(t);
  const { entry } = await incoming({ attachments: [pic(1)] }, -230);
  store.appendTimeline({ ...entry!, id: 'a', direction: 'outbound', status: 'sent', bubbles: [], text: 'ok' });
  assert.deepEqual((await ask('好的')).ids, []);
  assert.deepEqual((await ask('上一张图是什么？')).ids, ['image-1']);
  assert.deepEqual((await ask('刚发的图')).ids, ['image-1']);
});

test('same binding and fresh group media only, never another member’s directed message or a URL', async t => {
  const { store, pic, incoming, ask } = setup(t);
  await incoming({ attachments: [pic(1)] }, -601);
  await incoming({ attachments: [pic(2)], mentionsOtherOnly: true }, -4);
  const { entry } = await incoming({ attachments: [pic(3)] }, -3);
  for (const [i, patch] of ([
    { bindingKey: 'bot:group:different' }, { conversationType: 'direct' },
    { source: 'local_debug' }, { bubbles: [{ kind: 'image', assetUrl: 'https://invalid.test/private' }] },
    { bubbles: [{ kind: 'image', assetUrl: '/api/companion-im/assets/media/../state.json' }] },
  ] as Partial<ImTimelineEntry>[]).entries()) {
    store.appendTimeline({ ...entry!, ...patch, id: 'irrelevant-' + i });
  }
  const r = await ask('你看到图了吗');
  assert.deepEqual(r.ids, ['image-3']);
  assert.doesNotMatch(r.text, /invalid\.test|state\.json/);
  const dm = await ask('哪张图', { conversationType: 'direct', chatId: 'dm' });
  assert.deepEqual(dm.ids, []);
});

test('quote by msgIdx survives replies and beats nearby unrelated pictures', async t => {
  const { pic, incoming, ask } = setup(t);
  await incoming({ messageId: 'different-id', messageIndex: '32', attachments: [pic(6)] }, -720);
  await incoming({ attachments: [pic(7)] }, -3);
  const r = await ask('这个？', { replyToMessageId: '32' });
  assert.deepEqual(r.ids, ['image-6']);
  assert.match(r.text, /<dsh_im_reply_to>\[图1\]/);
  assert.deepEqual((await ask('这个？', { replyToMessageId: 'unknown' })).ids, []);
});

// Minimal marker stream for prefetch framing. The APP1 payload deliberately
// contains a thumbnail EOI. It cannot prove the outer scan was transferred.
const framedJpeg = Uint8Array.from([0xff,0xd8,0xff,0xe1,0,4,0xff,0xd9,
  0xff,0xda,0,8,1,1,0,0,63,0,10,0xff,0,17,0xff,0xd9]);

test('one truncated JPEG retries inside the original deadline, without leaking its signed URL', async t => {
  const { store } = setup(t);
  const warnings: string[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const downloader = new CompanionMediaPipeline(store, async (_url, init) => {
    signals.push(init?.signal);
    return new Response(signals.length === 1 ? framedJpeg.slice(0,-2) : framedJpeg);
  }, message => warnings.push(message));
  const [image] = await downloader.prefetchInboundAttachments([
    {kind:'image', url:'https://gchat.qpic.cn/p.jpg?secret=neverlog'},
  ]);
  assert.equal(signals.length,2);
  assert.equal(signals[0],signals[1]);
  assert.equal(image.sizeBytes,framedJpeg.length);
  assert.ok(image.localPath?.endsWith('.jpg'));
  assert.deepEqual(warnings,['[companion-im] image fetch INCOMPLETE_JPEG retry']);
});

test('a repeated truncation skips only that file, does not cache it or retry HTTP denial', async t => {
  const { store } = setup(t);
  const calls: string[] = [];
  const downloader = new CompanionMediaPipeline(store, async url => {
    const key = new URL(String(url)).pathname;
    calls.push(key);
    if (key === '/deny') return new Response(null,{status:403});
    return new Response(key === '/bad' ? framedJpeg.slice(0,-2) : framedJpeg);
  });
  const items = await downloader.prefetchInboundAttachments(['bad','ok','deny'].map(name =>
    ({kind:'image',url:'https://gchat.qpic.cn/'+name})));
  assert.deepEqual(calls,['/bad','/bad','/ok','/deny']);
  assert.deepEqual(items.map(x=>!!x.localPath),[false,true,false]);
  assert.equal(readdirSync(store.mediaDir).length,1);
  const aborted = new AbortController();
  aborted.abort();
  await downloader.prefetchInboundAttachments([{kind:'image',url:'https://gchat.qpic.cn/late'}],aborted.signal);
  assert.equal(calls.length,4);
});

test('QQ quoted media is preserved separately and can be admitted even without a local timeline hit', async t => {
  const { ask, store } = setup(t);
  const message = normalizeQqInboundMessage({
    kind: 'group', author: { id: 'member' }, groupOpenid: 'g', rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    msgIdx: '20', refMsgIdx: '18', content: '这是什么？',
    msgElements: [{ attachments: [{ content_type: 'image/png', url: 'https://gchat.qpic.cn/signed?a=secret' }] }],
  }, 'bot', new Set(), '');
  assert.equal(message?.messageIndex, '20');
  assert.equal(message?.attachments, undefined);
  assert.equal(message?.replyImages?.length, 1);
  const downloader = new CompanionMediaPipeline(store, async () =>
    new Response(framedJpeg));
  const replyImages = await downloader.prefetchInboundAttachments(message!.replyImages!);
  assert.equal(replyImages[0].mimeType, 'image/jpeg');
  const r = await ask(message!.text, { ...message, replyImages });
  assert.deepEqual(r.ids, ['image-0']);
  assert.doesNotMatch(r.text, /signed|secret/);
});

test('a broken image only degrades itself, byte signature beats declared type, no private data in logs', async t => {
  const { pic, ask, warnings, prompts } = setup(t);
  const r = await ask('比较', { attachments: [
    pic(99), pic(8, 4 * 1024 * 1024 + 1), pic(8, 4 * 1024 * 1024 + 1),
    { kind: 'image', url: 'https://gchat.qpic.cn/private?token=secret' }, pic(9),
  ] });
  assert.deepEqual(r.ids, ['image-8', 'image-9']);
  assert.equal(prompts[0][1].attachment.mediaType, 'image/jpeg');
  assert.match(r.text, /图片未载入/);
  assert.doesNotMatch(r.text, /token|secret/);
  assert.deepEqual(warnings, ['[companion-im] image unavailable: INVALID_IMAGE']);
});

test('current uploads and quotes have first claim on the shared count and byte limits', async t => {
  const { pic, incoming, ask } = setup(t, { maxImagesPerMessage: 3, maxMessageImageBytes: 24, maxImageBytes: 12 });
  await incoming({ attachments: [pic(1)] }, -1);
  const result = await ask('对比', { attachments: [pic(4, 13), pic(2), pic(3)], replyImages: [pic(5), pic(6)] });
  assert.deepEqual(result.ids, ['image-2', 'image-3', 'image-5']);
  assert.deepEqual((await ask('对比', { attachments: [pic(4, 10), pic(8, 10)] })).ids, ['image-4', 'image-8']);
});

test('stale cache bytes and unavailable DSH service cannot masquerade as native image blocks', async t => {
  const { pic, incoming, ask } = setup(t);
  const original = pic(1);
  await incoming({ attachments: [original] }, -10);
  writeFileSync(original.localPath, Buffer.from([0xff, 0xd8, 0xff, 0, 2]));
  assert.deepEqual((await ask('看看图')).ids, []);
  const offline = setup(t, {}, true);
  const result = await offline.ask('图片', { attachments: [offline.pic(1)] });
  assert.deepEqual(result.ids, []);
  assert.match(result.text, /图片未载入/);
});
