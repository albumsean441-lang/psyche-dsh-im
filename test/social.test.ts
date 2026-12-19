import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import { normalizeQqInboundMessage } from '../src/transports/qq-official.ts';
import { parseExample, renderCommand, replyWindow, socialToolName } from '../src/social.ts';

const key = 'bot:group:room';
const next = () => new Promise(resolve => setImmediate(resolve));
let seq = 0;
function message(sender: string, bot: boolean | undefined, content: string, target = '', extra: object = {}) {
  const n = ++seq;
  return normalizeQqInboundMessage({ kind: 'group', groupOpenid: 'room', timestamp: new Date().toISOString(),
    messageId: 'msg' + n, msgIdx: 'idx' + n, senderId: sender, senderIsBot: bot,
    content: target ? '<@!' + target + '> ' + content : content,
    rawEventType: target === 'me' ? 'GROUP_AT_MESSAGE_CREATE' : 'GROUP_MESSAGE_CREATE',
    mentions: target ? [{ is_you: target === 'me', member_openid: target }] : [], ...extra,
  }, 'bot', new Set(['me']), '')!;
}
function fixture(t: TestContext, mediaFetch?: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'cim-social-'));
  const store = new CompanionImStateStore(dir);
  const sent: string[][] = [];
  const flags = { allow: false, quiet: false, wrong: false, stop: false };
  const bridge = { pluginVersion: '0.6.1', contractVersion: 1, ensureImScopeBound() {},
    subscribeEvents: () => () => {}, setOutboxTransport: () => () => {},
    async evaluateInbound() { return { shouldEnter: !flags.quiet, fieldType: 'public_group' }; } };
  const hub = new CompanionSessionHub({
    config: { dataDir: dir, workspaceDir: join(dir, 'work'), ownerPresetId: 'owner', socialPresetId: 'social' },
    store, media: new CompanionMediaPipeline(store), sse: new CompanionSseBus(0),
    mediaFetch, bridge: bridge as any, dshCtx: { get(name: string) {
      if (name === 'agents') return { get: (id: string) => ({ session: { id: flags.wrong ? 'stranger' : id } }) };
    } },
  });
  const social = hub.social;
  hub.upsertBot({ botId: 'bot', enabled: true, dryRun: false, markdownEnabled: true });
  for (const chatId of ['room', 'other', 'dm']) hub.bindExistingSession({ botId: 'bot', chatId,
    conversationType: chatId === 'dm' ? 'direct' : 'group', sessionId: chatId, dryRun: false, syncEnabled: true });
  const transport = { getStatus: () => ({ state: 'connected' }), stop: async () => {},
    async sendGroupCommand(...args: string[]) { sent.push(args); return true; } };
  (hub as any).transports.set('bot', transport);
  let tool: any;
  const room = () => social.list().find(row => row.key === key)!;
  social.mount({ register(def) { tool = def; }, async execute({ agent, calls }: any) {
    const { name, arguments: params } = calls[0];
    assert.equal(name, socialToolName);
    if (!flags.allow) return;
    const request = JSON.parse(params);
    assert.deepEqual(Object.keys(request), ['requestId']);
    assert.ok(!(await tool.execute(request, { agent: { session: { id: 'other' } } })).sent);
    if (flags.stop) social.review({ key, action: 'revoke', id: room().candidates[0].id });
    await Promise.all([tool.execute(request, { agent }), tool.execute(request, { agent })]);
  } });
  t.after(async () => { await hub.dispose(); rmSync(dir, { recursive: true, force: true }); });
  function example(actor = 'alice', city = '成都', answer = '晴，气温 29℃', verb = '/tq') {
    const req = message(actor, false, verb + (city ? ' ' + city : ''), 'robot');
    social.accept(req);
    const res = message('robot', true, answer, '', { refMsgIdx: req.messageIndex });
    social.accept(res);
    return { req, res };
  }
  const approve = () => social.review({ key, action: 'approve', ...room().candidates[0], alias: '查天气', readOnly: true });
  const enable = () => social.review({ key, action: 'enable' });
  function ready() { enable(); example(); example('bob', '杭州'); example(); approve(); }
  return { store, dir, hub, flags, social, sent, tool, room, example, approve, ready, enable };
}

test('live social evidence is opt-in, per group, deduplicated, cross-user and removable', t => {
  const f = fixture(t);
  f.example();
  assert.equal(f.room().enabled, false);
  assert.throws(() => f.social.review({ key: 'bot:direct:dm', action: 'enable' }));
  f.enable();
  const { req, res } = f.example();
  f.social.accept(req); f.social.accept(res);
  assert.equal(f.room().candidates[0].quotes, 1);
  f.example(); f.example();
  assert.throws(f.approve);
  f.example('bob');
  assert.throws(f.approve);
  f.example('bob', '武汉');
  f.approve();
  const persisted = new CompanionImStateStore(f.dir).socialRoom(key);
  assert.equal(persisted?.candidates[0].approved?.alias, '查天气');
  assert.doesNotMatch(JSON.stringify(persisted), /alice|bob|成都|武汉|29℃|idx\d|msg\d/);
  assert.doesNotMatch(JSON.stringify(f.social.list()), /actor|salt|samples|seen/);
  assert.throws(() => f.social.review({ key: 'bot:group:other', action: 'approve', ...f.room().candidates[0] }));
  f.example('a', '杭州', '未知指令'); f.example('b', '武汉', '格式错误');
  assert.equal(f.room().candidates[0].alias, undefined);
  f.social.review({ key, action: 'disable' });
  assert.equal(new CompanionImStateStore(f.dir).socialRoom(key), undefined);
  f.enable(); f.example();
  f.store.deleteBinding(key);
  assert.equal(f.store.socialRoom(key), undefined);
});

test('ignores proximity, ambiguity, other groups, non-bots, forged names and stale events', t => {
  const f = fixture(t);
  f.enable();
  const req = message('alice', false, '天气 成都', 'robot');
  f.social.accept(req);
  for (const ev of [
    message('robot', true, '气温 1℃'), message('robot', true, '气温 1℃', '', { refMsgIdx: 'wrong' }),
    message('stranger', true, '气温 1℃', '', { refMsgIdx: req.messageIndex }),
    message('robot', false, '气温 1℃', '', { refMsgIdx: req.messageIndex }),
    message('robot', true, '气温 1℃', '', { refMsgIdx: req.messageIndex, groupOpenid: 'other' }),
    message('robot', true, '气温 1℃', '', { refMsgIdx: req.messageIndex, timestamp: '2000-01-01' }),
  ]) f.social.accept(ev);
  f.social.accept(message('alice', false, '天气 杭州', 'robot'));
  f.social.accept(message('robot', true, '气温 1℃', 'alice'));
  assert.equal(f.room().candidates.length, 0);
  f.social.accept(message('bob', false, '天气 杭州', 'robot'));
  f.social.accept(message('robot', true, '气温 1℃', 'bob'));
  assert.equal(f.room().candidates[0].quotes, 0);
  assert.throws(f.approve);
});

test('learns a new syntax without granting it, rejects write operations and unbounded arguments', t => {
  const f = fixture(t);
  f.enable();
  for (const who of ['alice','bob','alice']) f.example(who, '', '当前时间 12:15', '/mystery');
  assert.equal(f.room().candidates[0].effect, '时间');
  assert.throws(f.approve);
  for (const cmd of ['/reset', '充值', '/kick', '天气 发送消息', '天气 https://a', '天气 北京\n/转账', '/calc 1+2;whoami']) {
    assert.equal(parseExample(cmd), undefined, cmd);
  }
  assert.equal(parseExample('/calc 10+2')?.slot, 'math');
  assert.equal(parseExample('天气杭州')?.space, '');
});

test('one human request goes through the DSH registry once and only after both approvals', async t => {
  const f = fixture(t);
  f.ready();
  const ask = () => message('joe', false, '调用 查天气 厦门', 'me');
  const declined = ask();
  assert.ok(f.social.accept(declined));
  await next();
  assert.match(f.room().lastStatus, /DSH/);
  f.flags.allow = true;
  assert.deepEqual(await f.tool.execute({ requestId: 'made-up' }, { agent: { session: { id: 'room' } } }), { sent: false });
  for (const ev of [declined, message('joe', undefined, '调用 查天气 厦门', 'me'), message('joe', true, '调用 查天气 厦门', 'me'),
    message('joe', false, '调用 查天气 厦门', 'me', { refMsgIdx: 'quote' }), message('joe', false, '调用 查天气 厦门'),
    message('joe', false, '调用 查天气 删除', 'me'), message('joe', false, '调用 查天气 北京\n/help', 'me'),
    message('joe', false, '调用 查天气 厦门', 'me', { groupOpenid: 'other' }),
    message('joe', false, '调用 查天气 厦门', 'me', { mentions: [{ is_you: true }, { member_openid: 'stranger' }] }),
    message('joe', false, '调用 查天气 厦门', 'me', { timestamp: '2000-01-01' })]) {
    f.social.accept(ev); await next();
  }
  for (const flag of ['quiet', 'wrong'] as const) {
    f.flags[flag] = true; f.social.accept(ask()); await next(); f.flags[flag] = false;
  }
  f.store.updateSettings({ globalDryRun: true }); f.social.accept(ask()); await next();
  f.store.updateSettings({ globalDryRun: false });
  f.store.updateBinding(key, { syncEnabled: false }); f.social.accept(ask()); await next();
  f.store.updateBinding(key, { syncEnabled: true });
  assert.equal(f.sent.length, 0);
  const live = ask();
  f.social.accept(live); f.social.accept(live); await next();
  f.social.accept(live); f.social.accept(ask()); await next();
  assert.deepEqual(f.sent, [['room', live.messageId, 'robot', '/tq 厦门']]);
  assert.equal(new CompanionImStateStore(f.dir).socialRoom(key)?.count, 1);
});

test('revocation inside a pending DSH decision invalidates the in-flight grant', async t => {
  const f = fixture(t);
  f.ready(); f.flags.allow = true; f.flags.stop = true;
  f.social.accept(message('joe', false, '调用 查天气 杭州', 'me'));
  await next();
  assert.equal(f.room().candidates[0].alias, undefined);
  assert.equal(f.sent.length, 0);
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAGUlEQVR4nO3BMQEAAADCoPVP7WENoAAAAG4MIAABt9NlCQAAAABJRU5ErkJggg==', 'base64');
function imageReply(target: string, path: string, extra: object = {}) {
  return { ...message('stats', true, '', target, extra), attachments: [{ kind: 'image' as const, localPath: path }] };
}

test('induction separates account-bound commands and redacts ship names and values', t => {
  const f = fixture(t);
  f.enable();
  for (const input of ['/wws me ship ExampleShip', 'wws me recent 7', '/wws单船 测试船名', '/近期随机战绩',
    '/筛选船只数据 10', '/wws圣诞船池', '/猪猪加抽', '/今日猪猪']) {
    const pattern = parseExample(input);
    assert.equal(pattern?.slot, 'observed', input);
    assert.equal(renderCommand(pattern!, pattern!.value), undefined);
    const q = message('first', false, input, 'stats');
    f.social.accept(q);
    f.social.accept(imageReply('', 'ignored', { refMsgIdx: q.messageIndex }));
  }
  const candidates = f.room().candidates;
  assert.equal(candidates.length, 8);
  assert.ok(candidates.every(c => c.reason && c.pending === 1 && c.matches === 0));
  assert.match(candidates[0].reason, /me/);
  assert.match(candidates[0].syntax, /me ship 〈参数〉/);
  assert.doesNotMatch(JSON.stringify(f.store.socialRoom(key)), /ExampleShip|测试船名|first/);
  for (const cmd of ['/wws update', '/wws bind me', '/wws me https://bad', '/wws 绑定']) assert.equal(parseExample(cmd), undefined);
  assert.throws(f.approve);
});

test('latency adapts only from explicit quotes and never disambiguates overlapping requests by time', t => {
  const f = fixture(t);
  f.enable();
  const room = f.store.socialRoom(key)!;
  const now = Date.now();
  room.enabledAt = now - 100_000;
  const send = (lag: number) => {
    const q = message('player', false, '/wws近期', 'stats', { timestamp: new Date(now - lag).toISOString() });
    f.social.accept(q);
    return q;
  };
  send(11_000);
  f.social.accept(imageReply('player', 'ignored'));
  assert.equal(f.room().candidates[0].total, 1);
  assert.ok(f.room().candidates[0].median! >= 11);
  assert.equal(replyWindow(room, 'stats'), 20_000);
  for (const delay of [23_000, 26_000, 24_000, 29_000]) {
    const req = send(delay);
    f.social.accept(imageReply('other', 'ignored', { refMsgIdx: req.messageIndex }));
    f.social.accept(imageReply('', 'ignored', { refMsgIdx: req.messageIndex }));
  }
  assert.equal(replyWindow(room, 'stats'), 30_000);
  assert.equal(replyWindow(room, 'other'), 20_000);
  send(23_000); f.social.accept(imageReply('player', 'ignored'));
  assert.equal(f.room().candidates[0].total, 6);
  send(34_000); send(1000); f.social.accept(imageReply('player', 'ignored'));
  assert.equal(f.room().candidates[0].total, 6);
});

test('image recognition needs independent opt-in, a matched bot and valid bytes, no sticker or replay', async t => {
  const bodies: string[] = [];
  const f = fixture(t, async (_url, init) => {
    bodies.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: '{"kind":"ship_stats","confidence":0.98,"text":"never-store"}' } }] });
  });
  f.enable();
  const path = f.hub.media.saveMediaBuffer(png, 'test.png').localPath;
  const send = () => f.social.accept(message('alice', false, '/wws me ship PrivateName', 'stats'));
  assert.throws(() => f.social.review({ key, action: 'images', enabled: true }));
  f.store.saveMediaConfig({ ...f.store.getMediaConfig(), visionModel: 'vision', chatUrl: 'https://test.invalid' });
  send(); f.social.accept(imageReply('alice', path));
  assert.equal(f.room().analyzeImages, false);
  f.social.review({ key, action: 'images', enabled: true });
  assert.equal(f.social.list().find(row => row.key !== key)!.analyzeImages, false);
  f.social.accept(imageReply('alice', path));
  send(); f.social.accept(imageReply('alice', join(f.dir, 'not-image.png')));
  send(); f.social.accept(imageReply('other', path));
  f.social.accept(imageReply('alice', path, { senderIsBot: false }));
  await next();
  assert.equal(bodies.length, 0);
  const receipt = imageReply('alice', path);
  assert.equal(f.social.accept(receipt), true);
  f.social.accept(receipt);
  await next();
  send(); f.social.accept(imageReply('alice', path));
  await next();
  assert.equal(bodies.length, 1);
  assert.doesNotMatch(bodies[0], /PrivateName|alice|group:room/);
  assert.doesNotMatch(JSON.stringify(f.store.socialRoom(key)), /never-store|PrivateName|alice|base64/);
  assert.equal(f.room().candidates[0].effect, '单船数据');
  assert.equal(f.room().candidates[0].classified, 1);
  assert.throws(f.approve);
  assert.equal(f.store.listStickers().length, 0);
  assert.equal(f.sent.length, 0);
});

test('stopping receipt analysis cancels in-flight results and queued demonstrations', async t => {
  let signal: AbortSignal | null | undefined;
  const f = fixture(t, async (_url, init) => {
    signal = init?.signal;
    await next();
    return Response.json({ choices: [{ message: { content: '{"kind":"battle_stats","confidence":1}' } }] });
  });
  f.enable();
  f.store.saveMediaConfig({ ...f.store.getMediaConfig(), visionModel: 'vision', chatUrl: 'https://test.invalid' });
  f.social.review({ key, action: 'images', enabled: true });
  const path = f.hub.media.saveMediaBuffer(png).localPath;
  f.social.accept(message('alice', false, '/近期随机战绩', 'stats'));
  f.social.accept(imageReply('alice', path));
  f.social.review({ key, action: 'images', enabled: false });
  assert.ok(signal?.aborted);
  await next(); await next();
  assert.equal(f.room().candidates[0].classified, 0);
});

test('missing human identity and corroborated bot flags never supply approval evidence', t => {
  const f = fixture(t);
  f.enable();
  for (const actor of ['aa', 'bb', 'cc', 'dd']) {
    const q = message(actor, undefined, '/ping', 'robot', { mentions: [{ member_openid: 'robot', bot: true }] });
    f.social.accept(q);
    f.social.accept(message('robot', undefined, 'pong', '', { refMsgIdx: q.messageIndex }));
  }
  assert.equal(f.room().candidates[0].unverified, 4);
  assert.throws(f.approve);
  f.example('user', '', '获得一只猪猪，铜钱 30', '/今日猪猪');
  f.example('user', '', '没有recent数据', '/近期随机战绩');
  assert.equal(f.room().candidates[1].effect, '游戏互动');
  assert.equal(f.room().candidates[2].errors, 1);
});

test('unknown multi-argument patterns stay local without positive bot identification', async t => {
  let calls = 0;
  const f = fixture(t, async () => { calls++; throw new Error('unexpected'); });
  f.enable();
  f.store.saveMediaConfig({ ...f.store.getMediaConfig(), visionModel: 'vision', chatUrl: 'https://test.invalid' });
  f.social.review({ key, action: 'images', enabled: true });
  const path = f.hub.media.saveMediaBuffer(png).localPath;
  const query = message('first', undefined, '/lookup me ItemName 10', 'stats');
  f.social.accept(query);
  const receipt = imageReply('first', path, { senderIsBot: undefined });
  assert.ok(f.social.accept(receipt));
  await next();
  assert.equal(calls, 0);
  assert.equal(f.room().candidates[0].syntax, '/lookup me 〈参数〉 〈数量〉');
  assert.equal(f.room().candidates[0].effect, null);
  assert.equal(f.room().candidates[0].unverified, 1);
  assert.throws(f.approve);
  assert.doesNotMatch(JSON.stringify(f.store.socialRoom(key)), /ItemName/);
});
