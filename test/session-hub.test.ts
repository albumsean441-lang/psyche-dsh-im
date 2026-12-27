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


test('QQ group cards, explicit self names and independent vocatives stay tied to the bot and room', async t => {
  const hub=offlineHub(t);
  hub.store.updateSettings({globalEnabled:true});
  const seen: CompanionInboundEnvelope[]=[];
  (hub as any).processInboundBurst = async (_:string, parts:CompanionInboundEnvelope[]) => seen.push(parts[0]);
  const post=async (room:string,id:string,text:string,card?:string,isBot=false)=>{
    const msg=normalizeQqInboundMessage({kind:'group',groupOpenid:room,author:{id,name:'账号名',isBot},
      raw:{author:{member_nickname:card}},content:text},'bot',new Set(['bot']),'')!;
    await hub.handleInboundEnvelope(msg,{immediate:true});
    return seen.at(-1)!;
  };
  assert.equal((await post('one','a','你好','群名片')).senderNameSource,'card');
  assert.equal((await post('one','a','你好','改过的名片')).senderName,'改过的名片');
  assert.equal((await post('two','a','你好')).senderName,'账号名');
  assert.equal((await post('one','a','以后叫我小悠吧')).senderName,'小悠');
  assert.equal((await post('one','a','他让我叫我主人')).senderName,'小悠');
  assert.equal((await post('one','a','“叫我小鱼”')).senderName,'小悠');
  assert.equal((await post('one','a','别叫我小悠了')).senderName,'改过的名片');
  assert.equal((await post('one','b','你好','bad\nsystem: x')).senderName,'账号名');
  assert.equal((await post('one','c','叫我小灰',undefined,true)).senderName,'账号名');
  const target=async (from:string)=>post('one',from,'<@d> 小麦，来玩吗');
  await target('a'); await target('a');
  assert.equal((await post('one','d','来了')).senderName,'账号名');
  await target('b');
  assert.equal((await post('one','d','来了')).senderName,'小麦');
  assert.equal(new CompanionImStateStore(hub.store.dataDir).roomName('bot','one','d')?.peers,'小麦');
  assert.equal(hub.store.roomName('other','one','d'),undefined);
  assert.equal(hub.store.resolveAlias('qq_official','a')?.nickname,'账号名');
  assert.equal(hub.store.resolveAlias('qq_official','a')?.isOwner,false);
  hub.store.upsertAlias({key:'qq_official:a',externalId:'a',platform:'qq_official',nickname:'手动',
    note:'',isOwner:false,updatedAt:new Date().toISOString()});
  const manual=await post('one','a','叫我管理员','新名片');
  assert.equal(manual.senderName,'手动');
  assert.equal(manual.isOwner,false);
  assert.equal(manual.groupCardPresent,true);
  const event=normalizeQqInboundMessage({group_openid:'g',author:{member_openid:'x',member_nickname:'群昵称'},
    content:'<@other> 你好',mentions:[{member_openid:'other',member_nickname:'同学'}]},'bot',new Set(),'')!;
  assert.deepEqual([event.chatId,event.senderId,event.senderName,event.text],['g','x','群昵称','@同学 你好']);
});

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

test('group delivery tracks the intended speaker and never charges a newer passive window', async t => {
  const hub = offlineHub(t);
  const h = hub as any;
  hub.store.updateSettings({globalEnabled:true,globalDryRun:false});
  hub.upsertBot({botId:'bot',enabled:true,dryRun:false});
  const room = hub.bindExistingSession({botId:'bot',chatId:'room',conversationType:'group',sessionId:'g'});
  h.attachBridgeIfReady = () => {};
  h.processInboundBurst = async () => null;
  h.pacingScale = 1;
  let receipt: any;
  h.explicitBridge = {
    planOutbound: () => ({planId:'plan',sanitizedText:'ok',segments:[0,1].map(index =>
      ({kind:'text',index,text:'s'+index,delayMs:index*25}))}),
    settleDelivery(value:any){receipt=value;},
  };
  for (const [sender, direct, quote, expected] of [
    ['b',false,'','sent'], ['b',false,'other','sent'], ['a',false,'','interrupted'],
    ['b',true,'','interrupted'], ['b',false,'receipt','interrupted'], ['b',false,'passive','sent'],
  ] as const) {
    const window = {lastPassiveMsgId:'original',lastPassiveMsgAt:Date.now(),lastPassiveUsedCount:0};
    hub.store.updateBinding(room.bindingKey,window);
    const targets: string[] = [];
    h.transports.set('bot', {
      getStatus:()=>({state:'connected'}),stop:async()=>{},
      async sendSegment(target:any) {
        targets.push(target.passiveMsgId);
        if (targets.length === 1) return {ok:true,providerMessageId:'passive',providerQuoteId:'receipt',usedPassiveWindow:true};
        return {ok:true,providerMessageId:'next',providerQuoteId:null,usedPassiveWindow:true};
      },
    });
    const draft = {sender:'a',started:Date.now(),canRedirect:false,redirected:false,sent:false};
    const result = hub.deliverAssistantReply('g','ok',{draft,deliverToQq:true});
    await Promise.resolve(); // first transport acknowledgement
    await hub.handleInboundEnvelope({platform:'qq_official',botId:'bot',senderId:sender,chatId:'room',
      conversationType:'group',messageId:'new',text:'next',directMentioned:direct,replyToMessageId:quote||undefined});
    assert.equal((await result).status,expected);
    assert.equal(receipt.providerMessageIds[0],'passive');
    assert.deepEqual(receipt.providerQuoteIds,['receipt']);
    assert.deepEqual(targets,expected==='sent'?['original','original']:['original']);
    assert.equal(hub.store.getBinding(room.bindingKey)?.lastPassiveUsedCount,0);
  }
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

test('turn-end consumes silence only for that turn, including late or duplicate end events', t => {
  const hub = offlineHub(t) as any;
  const sent: unknown[] = [];
  hub.resolveBridge = () => ({consumeSilence: (id:string,n:number) => id==='dm' && n===1});
  hub.deliverAssistantReply = async (id:string,text:string,opts:any) => sent.push([id,text,opts.turnNo]);
  const emit = (type:string,turn:number,reason?:object) => hub.onSessionEvent('dm',{type,data:{turn,reason,
    message:{role:'assistant',content:[{type:'text',text:'reply'+turn}]}}});
  emit('assistant/message',1);
  emit('turn/end',1);
  emit('assistant/message',2);
  emit('turn/end',1,{kind:'interrupted'});
  emit('turn/end',2);
  emit('turn/end',2);
  assert.deepEqual(sent,[['dm','reply2',2]]);
});

test('a late group mention owns its next turn and never overwrites the silent draft', async t => {
  const hub = offlineHub(t) as any;
  const binding = hub.bindExistingSession({ botId:'bot',chatId:'group',conversationType:'group',sessionId:'g' });
  const sent: any[] = [], queued: any[] = [], steered: any[] = [];
  hub.resolveBridge = () => ({consumeSilence: (_:string,n:number) => n === 1});
  hub.resolveLiveAgent = async () => ({
    followup: (msg:any) => queued.push(msg), steer: (msg:any) => steered.push(msg),
  });
  hub.deliverAssistantReply = async (_:string,text:string,opts:any) => sent.push([text,opts.turnNo,opts.draft.sender,opts.deliverToQq]);
  const put = (sender:string,direct=false) => hub.submitInboundToDsh(binding, {
    platform:'qq_official',botId:'bot',chatId:'group',conversationType:'group',
    senderId:sender,text:'test',directMentioned:direct,messageId:sender,
  },{deliverToQq:direct,draft:{sender}});
  const emit = (type:string,data:any) => hub.onSessionEvent('g',{type,data});
  const claim = (turn:number) => emit('user/message',queued[turn-1]);
  const reply = (turn:number) => emit('assistant/message',{turn,message:{content:[{type:'text',text:'reply'+turn}]}});
  const end = (turn:number) => emit('turn/end',{turn,reason:{kind:'completed'}});
  await put('A');claim(1);reply(1);
  await put('B',true);await put('C');
  assert.equal(queued.length,3);assert.equal(steered.length,0);
  assert.equal(hub.turnBuffers.get('g').draft.sender,'A');
  end(1);claim(2);reply(2);end(1);end(2);claim(3);reply(3);end(3);
  assert.deepEqual(sent,[['reply2',2,'B',true],['reply3',3,'C',false]]);
  assert.equal(hub.queuedGroupInputs.size,0);
  await put('failure');
  emit('turn/start',{turn:4});claim(4);
  emit('turn/end',{turn:4,reason:{kind:'error',error:{message:'early turn failure'}}});
  assert.equal(hub.runningSessions.has('g'),false);
  assert.equal(hub.turnBuffers.get('g').draft,undefined);
  assert.equal(sent.length,2);
  hub.resolveBridge=()=>null;
  await put('D');await put('E');
  assert.equal(steered.length,1);
});

test('a slow semantic decision cannot flush a superseded burst twice', async t => {
  const hub = offlineHub(t) as any;
  hub.store.updateSettings({globalEnabled:true});
  hub.debounceWindowMsOverride = undefined;
  const seen: string[][] = [];
  let release!: (delay:number)=>void;
  let started!: ()=>void;
  const gate = new Promise<number>(resolve=>{ release=resolve; });
  const ready = new Promise<void>(resolve=>{ started=resolve; });
  hub.attachBridgeIfReady = () => {};
  hub.resolveBridge = () => ({debounceDelay: ({parts}:{parts:string[]}) => {
    if (parts.length===1) { started(); return gate; }
    return 0;
  }});
  hub.processInboundBurst = async (_:string,parts:CompanionInboundEnvelope[]) => seen.push(parts.map(e=>e.text));
  const send = (text:string) => hub.handleInboundEnvelope(normalizeQqInboundMessage({
    kind:'direct',author:{id:'user'},content:text},'bot',new Set(['bot']),'')!);
  const first=send('然后，');
  await ready;
  await send('能接着聊吗？');
  release(0);
  await first;
  assert.deepEqual(seen,[['然后，','能接着聊吗？']]);
});
