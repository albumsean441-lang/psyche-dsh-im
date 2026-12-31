import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createCompanionImHttpHandler } from '../src/api/http-routes.ts';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import { QQ_OFFICIAL_CAPABILITIES, type CompanionInboundEnvelope, type OutboundSegment } from '../src/types.ts';
import { cleanTags, MediaModels, speechRequest, visionFrame } from '../src/hub/media-models.ts';
import { chooseSpeech, detectLanguage } from '../src/hub/speech.ts';
import { defaultMediaConfig, parseMediaConfig, publicMediaConfig, type MediaConfig } from '../src/multimodal.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRikAAAAASUVORK5CYII=', 'base64');
const group = 'bot:group:room';
const vision = { chatUrl: 'https://example.invalid/chat', visionModel: 'vision', chatKey: 'hidden-vision' };
const speech = { speechEnabled: true, speechUrl: 'https://example.invalid/speech', speechKey: 'hidden-speech',
  speechProvider: 'http' as const, probability: 100, voice: 'v1', emotions: true };
const okResult = { isSticker: true, shareable: true, tags: ['开心', '拍手'], confidence: 0.95 };
function chat(value: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] }));
}
function wave() {
  const wav = Buffer.alloc(44 + 4800);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}
function fixture(t: TestContext, mediaFetch: typeof fetch, patch: Partial<MediaConfig> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cim-multimodal-'));
  const store = new CompanionImStateStore(dir);
  const media = new CompanionMediaPipeline(store);
  const sent: OutboundSegment[] = [];
  const hub = new CompanionSessionHub({
    config: { dataDir: dir, workspaceDir: join(dir, 'work'), ownerPresetId: 'owner', socialPresetId: 'social' },
    store, media, mediaFetch, sse: new CompanionSseBus(0), bridge: null, pacingScale: 0, debounceWindowMs: 0,
  });
  hub.upsertBot({ botId: 'bot', enabled: true, dryRun: false });
  for (const chatId of ['room', 'other', 'dm']) hub.bindExistingSession({
    botId: 'bot', chatId, conversationType: chatId === 'dm' ? 'direct' : 'group', sessionId: chatId,
  });
  const transport = {
    capabilities: QQ_OFFICIAL_CAPABILITIES,
    getStatus: () => ({ state: 'connected' }), stop: async () => {},
    sendSegment: async (_target: unknown, seg: OutboundSegment) => {
      sent.push(seg);
      return { ok: true, usedPassiveWindow: true, providerMessageId: 'r' + sent.length, degradedToText: false };
    },
  };
  (hub as any).transports.set('bot', transport);
  store.saveMediaConfig(parseMediaConfig(defaultMediaConfig(), patch, [group]));
  const envelope = (n = 0): CompanionInboundEnvelope => ({
    platform: 'qq_official', botId: 'bot', chatId: 'room', conversationType: 'group', senderId: 'private-sender',
    text: 'private-message', directMentioned: false, attachments: [{ kind: 'image',
      localPath: media.saveMediaBuffer(Buffer.concat([png, Buffer.from([n])])).localPath }],
  });
  t.after(async () => {
    await hub.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, hub, store, media, sent, transport, envelope };
}

test('admin API supports vision upload, private keys, editing and non-destructive reclassification', async t => {
  let calls = 0;
  const { hub, store, dir } = fixture(t, async (_url, init) => {
    calls++;
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer hidden-vision');
    return chat({ ...okResult, tags: calls === 1 ? ['抱抱', '安慰'] : ['拥抱'] });
  });
  const handler = createCompanionImHttpHandler(hub);
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const api = async (path: string, method = 'GET', json?: object) => {
    const addr = server.address() as { port: number };
    const res = await fetch('http://127.0.0.1:' + addr.port + '/api/companion-im/' + path, {
      method, body: json && JSON.stringify(json), headers: { 'Content-Type': 'application/json' },
    });
    const raw = await res.text();
    assert.doesNotMatch(raw, /hidden-vision|hidden-speech/);
    return JSON.parse(raw);
  };
  assert.equal((await api('multimodal', 'PATCH', { ...vision, ...speech, collectGroups: [group], tagUploads: true })).config.hasChatKey, true);
  assert.equal((await api('multimodal', 'PATCH', { collectGroups: ['bot:direct:dm'] })).ok, false);
  assert.equal((await api('multimodal')).config.hasSpeechKey, true);
  assert.deepEqual((await api('multimodal')).stats.daily, store.recognitionReport());
  assert.equal((await api('stickers', 'POST', { tag: '坏文件', dataBase64: 'b29wcw==', fileName: 'fake.jpg' })).ok, false);
  const image = { tag: '', dataBase64: png.toString('base64') };
  const { sticker } = await api('stickers', 'POST', image);
  assert.equal(sticker.tag, '抱抱');
  assert.ok(!('localPath' in sticker));
  assert.equal((await api('stickers', 'POST', image)).duplicate, true);
  assert.equal(calls, 1);
  const path = 'stickers/' + sticker.stickerId;
  assert.equal((await api(path, 'PATCH', { tags: '摸摸，安慰，安慰' })).sticker.tag, '摸摸');
  assert.deepEqual((await api(path + '/suggest', 'POST')).tags, ['拥抱']);
  assert.equal(store.findStickerByTag('安慰')?.tag, '摸摸');
  assert.equal(store.findStickerByTag('拥抱'), null);
  const restart = new CompanionImStateStore(dir);
  assert.equal(restart.getMediaConfig().chatKey, 'hidden-vision');
  assert.equal(restart.listStickers()[0].edited, true);
  assert.equal((await api('bootstrap')).stickers[0].tag, '摸摸');
  assert.equal((await api('multimodal', 'PATCH', { chatUrl: 'https://new.invalid/chat' })).config.hasChatKey, false);
  assert.equal((await api(path, 'DELETE')).ok, true);
});

test('group vision uses a capped queue, only current enabled groups and direct image bytes, then shares across groups', async t => {
  const uploads: string[] = [];
  const { hub, store, envelope, sent } = fixture(t, async (_url, init) => {
    uploads.push(String(init?.body));
    return chat(okResult);
  }, { ...vision, collectGroups: [group], dailyLimit: 1 });
  const env = envelope();
  for (const other of [{ chatId: 'other' }, { isThirdPartyBot: true }, { conversationType: 'direct' as const },
    { attachments: [], replyImages: env.attachments }, { platform: 'local_im' as const },
    { attachments: [{ kind: 'image' as const, localPath: store.statePath }] }]) hub.stickers.observe({ ...env, ...other });
  store.updateSettings({ globalDryRun: true });
  hub.stickers.observe(env);
  store.updateSettings({ globalDryRun: false });
  assert.equal(uploads.length, 0);
  hub.stickers.observe(env);
  hub.stickers.observe(env);
  hub.stickers.observe(envelope(1));
  await hub.stickers.idle();
  assert.equal(uploads.length, 1);
  assert.match(uploads[0], /data:image\/png;base64,/);
  assert.doesNotMatch(uploads[0], /private-sender|private-message|room|file:|https:/);
  assert.equal(store.listStickers().length, 1);
  assert.equal(store.listStickers()[0].status, 'ready');
  assert.equal(store.recognitionReport().ready, 1);
  assert.match(hub.stickers.hint('group')!, /开心/);
  assert.equal(hub.stickers.hint('direct'), undefined);
  await hub.deliverAssistantReply('other', '好呀[表情:拍手]');
  assert.deepEqual(sent.map(s => s.kind), ['text', 'sticker']);
  const entry = await hub.deliverAssistantReply('dm', '好呀[表情:拍手]');
  assert.deepEqual(entry.bubbles.map(s => s.kind), ['text']);
  assert.equal((await hub.sendFromFrontendIm({ sessionId: 'dm', mode: 'direct_qq', stickerId: store.listStickers()[0].stickerId })).ok, false);
});

test('removing a binding or a bot revokes collection even if the identifier is later reused', t => {
  const { hub, store } = fixture(t, async () => assert.fail('unexpected model request'), { ...vision, collectGroups: [group] });
  store.deleteBinding(group);
  hub.bindExistingSession({ botId: 'bot', chatId: 'room', conversationType: 'group', sessionId: 'new' });
  assert.deepEqual(store.getMediaConfig().collectGroups, []);
  store.saveMediaConfig({ ...store.getMediaConfig(), collectGroups: [group] });
  store.deleteBot('bot');
  assert.deepEqual(store.getMediaConfig().collectGroups, []);
});

test('manual approval is required for low confidence, sensitive and unclassified images are discarded', async t => {
  const results = [{ ...okResult, confidence: 0.72 }, { ...okResult, shareable: false },
    { ...okResult, isSticker: false }, { ...okResult, confidence: 0.2 }, { ...okResult, confidence: '1' }];
  const { dir, hub, store, envelope } = fixture(t, async () => chat(results.shift()), { ...vision, collectGroups: [group] });
  for (let i = 0; i < 5; i++) hub.stickers.observe(envelope(i));
  await hub.stickers.idle();
  assert.equal(store.listStickers().length, 1);
  const record = store.listStickers()[0];
  assert.equal(record.status, 'pending');
  assert.equal(store.findStickerByTag('开心', 'group'), null);
  assert.equal(hub.stickers.hint('group'), undefined);
  assert.equal((await hub.sendFromFrontendIm({ sessionId: 'room', stickerId: record.stickerId })).ok, false);
  hub.stickers.edit(record.stickerId, { tags: ['鼓掌'], approve: true });
  assert.equal(store.findStickerByTag('鼓掌', 'group')?.stickerId, record.stickerId);
  store.deleteSticker(record.stickerId);
  const restart = new CompanionImStateStore(dir);
  assert.equal(restart.reserveRecognition(record.digest!, 30), false);
  assert.deepEqual(restart.recognitionReport(), { day: new Date().toISOString().slice(0,10), used:5, pending:1,
    ready:0, notShareable:1, notSticker:1, lowConfidence:1, failed:1, untagged:0, cancelled:0, unknown:0 });
});

test('recognition cancellation prevents late admission, vision failures preserve a manual upload', async t => {
  let release!: () => void;
  let start!: () => void;
  const started = new Promise<void>(resolve => { start = resolve; });
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const { hub, store, envelope } = fixture(t, async () => { start(); await waiting; return chat(okResult); },
    { ...vision, collectGroups: [group] });
  hub.stickers.observe(envelope());
  await started;
  hub.cancelMediaRequests();
  release();
  await hub.stickers.idle();
  assert.equal(store.listStickers().length, 0);
  assert.equal(store.recognitionReport().cancelled, 1);
  assert.equal(store.recognitionReport().failed, 0);
  const other = fixture(t, async () => new Response('no', { status: 500 }), { ...vision, tagUploads: true });
  const uploaded = await other.hub.stickers.upload(png, '好耶');
  assert.ok(uploaded.warning);
  assert.equal(uploaded.sticker.tag, '好耶');
  assert.equal(uploaded.sticker.status, 'ready');
});

test('old usage remains unclassified; settlement is single use and never credited to another UTC day', t => {
  const { store,dir } = fixture(t, async () => assert.fail('no model'));
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T23:59:58Z') });
  assert.ok(store.reserveRecognition('old',4));
  const complete = store.beginRecognition('reserved',4)!;
  complete('untagged');
  complete('failed');
  const late = store.beginRecognition('late',4)!;
  const copy = new CompanionImStateStore(dir).recognitionReport();
  assert.equal(copy.used,3);
  assert.equal(copy.unknown,2);
  assert.equal(copy.untagged,1);
  assert.equal(copy.failed,0);
  assert.doesNotMatch(JSON.stringify(copy),/reserved|late|old|private-sender/);
  t.mock.timers.tick(3000);
  assert.equal(store.recognitionReport().used,0);
  store.beginRecognition('new',4)!('ready');
  late('failed');
  assert.equal(store.recognitionReport().used,1);
  assert.equal(store.recognitionReport().ready,1);
  assert.equal(store.recognitionReport().failed,0);
});

test('paused sync and missing vision configuration consume no recognition quota', async t => {
  const { store,hub,envelope } = fixture(t, async () => assert.fail('no vision'), { ...vision,collectGroups:[group] });
  store.updateBinding(group,{syncEnabled:false});
  hub.stickers.observe(envelope(1));
  await hub.stickers.idle();
  store.updateBinding(group,{syncEnabled:true});
  store.saveMediaConfig({...store.getMediaConfig(),visionModel:'',chatUrl:''});
  hub.stickers.observe(envelope(2));
  await hub.stickers.idle();
  assert.equal(store.recognitionReport().used,0);
});

test('a later group message or sticker removal drops only the stale sticker, keeping text and delivery counts', async t => {
  for (const cause of ['conversation','removal','retag','policy']) {
    const {hub,store,sent,transport} = fixture(t,async () => assert.fail('no external calls'));
    await hub.stickers.upload(png,'鼓掌');
    const before = transport.sendSegment;
    transport.sendSegment = async (target,segment) => {
      const sent = await before(target,segment);
      if (segment.index===0) {
        if(cause==='conversation') store.updateBinding(group,{lastPassiveMsgId:'later',lastPassiveMsgAt:Date.now()});
        if(cause==='removal') store.deleteSticker(store.listStickers()[0].stickerId);
        if(cause==='retag') hub.stickers.edit(store.listStickers()[0].stickerId,{tags:['生气']});
        if(cause==='policy') hub.cancelMediaRequests();
      }
      return sent;
    };
    const entry=await hub.deliverAssistantReply('room','第一句[表情:鼓掌]第二句');
    assert.equal(entry.status,'sent',cause);
    assert.match(entry.errorText!,/表情/);
    assert.deepEqual(sent.map(s=>s.kind==='text'?s.text:s.kind),['第一句','第二句']);
    assert.equal(entry.bubbles.length,2);
    assert.ok(entry.bubbles.every(b=>b.delivered));
  }
});

test('expired and missing sticker-only replies never expose markup or produce a delivery receipt', async t => {
  const {hub,sent}=fixture(t,async()=>assert.fail('unexpected'));
  await hub.stickers.upload(png,'鼓掌');
  const old = { sender:'member', started:Date.now()-11_000, redirected:false, sent:false, canRedirect:false };
  for(const tag of ['鼓掌','不存在']) {
    const entry=await hub.deliverAssistantReply('room','[表情:'+tag+']',{draft:old});
    assert.equal(entry.status,'interrupted');
    assert.equal(entry.deliveredAtIso,undefined);
    assert.equal(sent.length,0);
  }
});

test('GIF classifier uses only the first frame, preserves original and excludes control tags', () => {
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  const animated = Buffer.concat([gif.subarray(0, -1), gif.subarray(19)]);
  assert.deepEqual(visionFrame(animated), gif);
  assert.ok(animated.length > gif.length);
  assert.deepEqual(cleanTags(['击掌', '击掌', '<qqbot-at-everyone />', '[表情:坏]', '笑']), ['击掌', '笑']);
});

test('default-off and explicit opt-in validate scopes, protocol, credentials, language and limits', () => {
  const off = defaultMediaConfig();
  assert.ok(!off.speechEnabled && !off.tagUploads && !off.collectGroups.length);
  for (const patch of [{ dailyLimit: 0 }, { visionModel: 2 }, { speechUrl: 'file:///tmp/audio' },
    { speechUrl: 'https://example.org/?api_key=private' }, { confidence: 70 }, { collectGroups: ['missing'] },
    { probability: 120 }, { speechProvider: 'unknown' }, { speechEnabled: true },
    { ...speech, languageMode: 'translate' }, { speechEnabled: true, readLanguages: [] }]) {
    assert.throws(() => parseMediaConfig(off, patch, []));
  }
  const c = parseMediaConfig(off, { ...speech, ...vision }, []);
  assert.doesNotMatch(JSON.stringify(publicMediaConfig(c)), /hidden-/);
  assert.equal(parseMediaConfig(c, { speechUrl: 'http://127.0.0.1:9898/speak' }, []).speechKey, '');
});

test('speech protocols emit only supported fields, escape SSML and leave mood tags out when unsupported', () => {
  const config = { ...defaultMediaConfig(), ...speech, speechModel: 'test', voices: { ja: 'japanese' } };
  const open = speechRequest({ ...config, speechProvider: 'openai', emotions: false }, '你好', 'zh', '开心');
  assert.match(speechRequest({ ...config, speechProvider: 'openai' }, 'hi', 'en', '开心').body, /instructions/);
  assert.doesNotMatch(speechRequest({ ...config, speechProvider: 'openai', speechModel: 'tts-1-hd' }, 'hi', 'en', '开心').body, /instructions/);
  assert.deepEqual(JSON.parse(open.body), { input: '你好', model: 'test', voice: 'v1', response_format: 'wav' });
  const gpt = JSON.parse(speechRequest({ ...config, speechProvider: 'gptSovits', reference: 'a.wav' }, 'こんにちは', 'ja', '开心').body);
  assert.equal(gpt.text_lang, 'ja');
  assert.equal(gpt.ref_audio_path, 'a.wav');
  assert.equal('emotion' in gpt, false);
  const azure = speechRequest({ ...config, speechProvider: 'azure' }, '<a&b>', 'ja', '开心');
  assert.match(azure.body, /&lt;a&amp;b&gt;/);
  assert.match(azure.body, /style="cheerful"/);
  assert.match(azure.body, /voice name="japanese"/);
  assert.equal(azure.headers['Ocp-Apim-Subscription-Key'], 'hidden-speech');
  assert.equal(JSON.parse(speechRequest(config, 'hi', 'en', '难过').body).emotion, 'sad');
  assert.ok(!speechRequest({ ...config, emotions: false }, 'hi', 'en', '难过').body.includes('emotion'));
});

test('one draw per reply with original language, cap, scope and content checks', () => {
  const c = { ...defaultMediaConfig(), ...speech, probability: 50 };
  const segment = (text: string) => ({ kind: 'text' as const, index: 0, delayMs: 0, text });
  assert.deepEqual(['你好', 'お早う', 'hello', '테스트', 'Привет', '234'].map(detectLanguage), ['zh', 'ja', 'en', 'ko', 'ru', undefined]);
  let draws = 0;
  const task = chooseSpeech(c, [segment('你好'), segment('朋友')], 'direct', 3, () => { draws++; return 0.49; });
  assert.equal(task?.original, '你好\n朋友');
  assert.equal(draws, 1);
  assert.equal(chooseSpeech(c, [segment('你好')], 'direct', 2, () => 0.5), undefined);
  assert.equal(chooseSpeech(c, [segment('你好')], 'group', 3, () => 0), undefined);
  assert.equal(chooseSpeech(c, [segment('你好')], 'direct', 1, () => 0), undefined);
  for (const text of ['안녕하세요', 'https://example.invalid', 'a'.repeat(281), '123', '[表情:摸摸]']) {
    assert.equal(chooseSpeech(c, [segment(text)], 'direct', 2, () => 0), undefined);
  }
});

test('voice-only translation changes spoken words but not written history, WAV transcodes with real silk-wasm', async t => {
  const calls: any[] = [];
  const { hub, media, sent } = fixture(t, async (url, init) => {
    calls.push(JSON.parse(String(init?.body)));
    return String(url) === vision.chatUrl ? chat('おはよう') : new Response(wave());
  }, { ...vision, ...speech, delivery: 'voice', languageMode: 'translate', targetLanguage: 'ja', translationModel: 'mt' });
  const entry = await hub.deliverAssistantReply('dm', '早上好');
  assert.equal(entry.status, 'sent');
  assert.equal(entry.text, '早上好');
  assert.equal(calls[0].model, 'mt');
  assert.equal(calls[1].text, 'おはよう');
  assert.equal(calls[1].language, 'ja');
  assert.equal(calls[1].emotion, 'calm');
  assert.deepEqual(sent.map(s => s.kind), ['voice']);
  const voice = sent[0];
  assert.ok(voice.kind === 'voice' && voice.text === '早上好');
  const encoded = await media.prepareVoiceForQq(voice);
  assert.ok(encoded.encodedAsSilk, encoded.warning);
  assert.ok(encoded.localPath?.endsWith('.silk'));
});

test('dual delivery sends text before calling TTS, never speaks drafts or falls back twice', async t => {
  let n = 0;
  const { hub, sent, store, transport } = fixture(t, async () => {
    n++;
    assert.equal(sent.at(-1)?.kind, 'text');
    return new Response(wave());
  }, speech);
  const result = await hub.deliverAssistantReply('dm', '晚上好');
  assert.equal(result.status, 'sent');
  assert.deepEqual(sent.map(s => s.kind), ['text', 'voice']);
  assert.ok(sent[1].kind === 'voice' && sent[1].textAlreadySent);
  await hub.deliverAssistantReply('dm', '仅本地', { deliverToQq: false });
  await hub.deliverAssistantReply('other', '群发言');
  store.updateSettings({ globalDryRun: true });
  await hub.deliverAssistantReply('dm', '试运行');
  store.updateSettings({ globalDryRun: false });
  transport.getStatus = () => ({ state: 'idle' });
  await hub.deliverAssistantReply('dm', '断开');
  assert.equal(n, 1);
});

test('invalid audio, malformed translation, and single-voice QQ degradation keep one original reply', async t => {
  for (const translate of [true, false]) {
    const { hub, sent } = fixture(t, async () => translate ? chat('<b>hi</b>') : new Response('not audio'),
      { ...vision, ...speech, delivery: 'voice', targetLanguage: 'en', languageMode: translate ? 'translate' : 'original' });
    const entry = await hub.deliverAssistantReply('dm', '你好');
    assert.deepEqual(sent.map(s => s.kind), ['text']);
    assert.equal(entry.text, '你好');
    assert.ok(entry.errorText);
  }
  const { hub, transport } = fixture(t, async () => new Response(wave()), { ...speech, delivery: 'voice' });
  transport.sendSegment = async () => ({ ok: true, providerMessageId: 'fallback', usedPassiveWindow: true, degradedToText: true });
  const downgraded = await hub.deliverAssistantReply('dm', '你好');
  assert.equal(downgraded.bubbles[0].kind, 'text');
  assert.equal(downgraded.status, 'sent');
});

test('an interrupted voice generation cannot deliver a stale reply', async t => {
  let start!: () => void;
  const began = new Promise<void>(resolve => { start = resolve; });
  const { hub, store, sent } = fixture(t, async (_url, init) => {
    start();
    return await new Promise<Response>((_resolve, reject) => {
      init!.signal!.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    });
  }, { ...speech, delivery: 'voice' });
  const late = hub.deliverAssistantReply('dm', '已经过时');
  await began;
  store.saveMediaConfig(defaultMediaConfig());
  await hub.deliverAssistantReply('dm', '新一轮');
  assert.equal((await late).status, 'interrupted');
  assert.deepEqual(sent.map(s => 'text' in s && s.text), ['新一轮']);
});

test('loopback endpoints support real HTTP requests without following redirects or exposing chat context', async t => {
  const paths: string[] = [];
  const server = createServer(async (req, res) => {
    paths.push(req.url!);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (req.url === '/redirect') return res.writeHead(302, { location: '/forbidden' }).end();
    if (req.url === '/chat' && body.messages[1].content[1].image_url.url.startsWith('data:image/png;base64,')) {
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(okResult) } }] }));
    }
    if (req.url === '/speech' && body.text === '你好') return res.end(wave());
    return res.writeHead(400).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + (server.address() as {port:number}).port;
  const c = { ...defaultMediaConfig(), ...vision, ...speech, chatUrl: base + '/chat', speechUrl: base + '/speech' };
  const models = new MediaModels();
  const signal = AbortSignal.timeout(3000);
  assert.deepEqual(await models.inspect(c, png, signal), okResult);
  assert.equal((await models.speak(c, '你好', 'zh', '平静', signal)).mime, 'audio/wav');
  await assert.rejects(models.inspect({ ...c, chatUrl: base + '/redirect' }, png, signal));
  assert.deepEqual(paths, ['/chat', '/speech', '/redirect']);
});
