import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import { autoToolName } from '../src/hub/public-search.ts';
import { searchSeed, groundedQuery, searchHits } from '../src/hub/search-content.ts';
import { searchDefaults, parseSearchSettings, searchPolicy } from '../src/search-config.ts';
import type { CompanionInboundEnvelope as Inbound } from '../src/types.ts';

const group='localbot:group:room';
const publicHit={title:'上海天气',url:'https://example.org/shanghai?utm_source=local',snippet:'晴朗'};
const message=(patch:Partial<Inbound>={}):Inbound=>({
  platform:'qq_official',botId:'localbot',chatId:'room',conversationType:'group',senderId:'speaker1',
  messageId:'real-msg-1',senderName:'小群友',text:'上海今天的天气适合出去玩吗？',directMentioned:false,
  receivedAtIso:new Date().toISOString(),...patch,
});
const drain=()=>new Promise<void>(resolve=>setImmediate(resolve));

async function setup(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'cim-auto-search-'));
  const store=new CompanionImStateStore(dir);
  const initiator=new AsyncLocalStorage<boolean>();
  const requests:any[]=[], sent:any[]=[], emitted:any[]=[], defs=new Map<string,any>();
  const flags={admit:true,allow:true,silent:false,wrongField:false};
  let receive!:(event:Inbound)=>void;
  const transport={getStatus:()=>({state:'connected'}),start:async()=>{},stop:async()=>{},
    onInbound(fn:typeof receive){receive=fn;return ()=>{};},onStatus(){return ()=>{};},
    async sendSegment(_target:unknown,segment:unknown) {
      sent.push(segment);return {ok:true,usedPassiveWindow:true,providerMessageId:'receipt'};
    }};
  const bridge={pluginVersion:'0.10.0',contractVersion:1,ensureImScopeBound(){},consumeSilence:()=>flags.silent,
    subscribeEvents:()=>()=>{},setOutboxTransport:()=>()=>{}, async evaluateInbound() {
      return {shouldEnter:flags.admit,fieldType:flags.wrongField?'private_dm':'public_group'};
    },planOutbound({rawText}:any){return {sanitizedText:rawText,segments:[{kind:'text',text:rawText,index:0,delayMs:0}]};},settleDelivery(){}};
  const agent={session:{id:'session',header:{agentPreset:'social'},requestContext:()=>({provider:'opencode-go'})},
    followup:async(m:unknown)=>{emitted.push(m);}};
  const web={ async search(input:unknown,_signal:AbortSignal) {
    assert.equal(initiator.getStore(),undefined);
    requests.push(input);
    return {sources:[publicHit]};
  }};
  const services:Record<string,any>={agents:{get:()=>agent,currentInitiator:()=>initiator.getStore()},web};
  const hub=new CompanionSessionHub({
    config:{dataDir:dir,workspaceDir:dir,ownerPresetId:'owner',socialPresetId:'social'},
    media:new CompanionMediaPipeline(store),sse:new CompanionSseBus(0),store,
    bridge:bridge as any,dshCtx:{get:(k:string)=>services[k]},transportFactory:()=>transport as any,
    debounceWindowMs:0, pacingScale:0, logger:{warn(){}},
  });
  t.after(async()=>{await hub.dispose();rmSync(dir,{recursive:true,force:true});});
  hub.search.mount({register(d:any){defs.set(d.name,d);},get:n=>defs.get(n),
    checkGuards:()=>flags.allow?undefined:{reason:'denied'},async execute(){assert.fail('unexpected explicit command');}});
  hub.upsertBot({botId:'localbot',enabled:true,dryRun:false,ownerOpenid:'owner',groupPolicy:'allow_interject'});
  await hub.startBot('localbot');
  hub.bindExistingSession({botId:'localbot',sessionId:'session',chatId:'room',conversationType:'group',syncEnabled:true,dryRun:false});
  store.updateBinding(group,{searchEnabled:true});
  const emit=(type:string,data:any)=>hub.onSessionEvent('session',{type,data});
  const start=async(e:Inbound=message())=>{
    const n=emitted.length;
    receive(e);await drain();
    if(emitted.length>n){
      emit('turn/start',{turn:1});
      emit('user/message',emitted[n]);
      for(const kind of ['runtime-context','plugin:dsh-companion-lab','time-context'])emit('user/message',{id:'ctx',source:{kind}});
    }
  };
  const ask=(query:unknown='上海 天气',actor:any=agent,signal?:AbortSignal)=>
    initiator.run(true,()=>defs.get(autoToolName).execute({query},{agent:actor,signal})) as Promise<{result:string}>;
  const end=async(text='上海今天是晴天',kind='completed')=>{
    emit('assistant/message',{turn:1,message:{content:[{type:'text',text}]}});
    emit('turn/end',{turn:1,reason:{kind}});
    await drain();
  };
  return {store,dir,hub,agent,requests,flags,sent,emitted,web,start,emit,ask,end};
}

test('DSH context does not revoke an admitted unmentioned QQ turn; evidence only accompanies the final answer',async t=>{
  const f=await setup(t);
  await f.start();
  assert.equal(f.emitted.length,1);
  assert.match((await f.ask()).result,/晴朗/);
  assert.deepEqual(f.requests,[{query:'上海 天气',maxResults:3,llmProvider:'opencode-go'}]);
  assert.equal(f.sent.length,0);
  assert.doesNotMatch((await f.ask('天气')).result,/晴朗/);
  await f.end();
  assert.equal(f.sent.length,1);
  assert.match(f.sent[0].text,/上海今天是晴天\n\n来源\nhttps:\/\/example.org\/shanghai$/);
  assert.doesNotMatch((await f.ask()).result,/晴朗/);
  assert.equal(f.requests.length,1);
  assert.equal(new CompanionImStateStore(f.dir).searchReport().auto,1);
});

test('a tool call cannot import terms from quoted text, model context or unrelated chats',async t=>{
  const f=await setup(t);
  await f.start(message({replyToText:'北京 故宫',replyToMessageId:'m'}));
  for(const q of ['北京 故宫','私人备忘录','上海 小群友','上海 speaker1','上海 @某人','上海 https://host.com','IP 127.0.0.1','上海 123456','天气 token','../.env'])
    assert.doesNotMatch((await f.ask(q)).result,/晴朗/);
  assert.equal(f.requests.length,0);
  assert.match((await f.ask('上海 天气')).result,/晴朗/);
  assert.doesNotMatch(JSON.stringify(f.requests),/北京|故宫|备忘录|小群友/);
});

test('a simulated, ordinary DSH or forged message has no live search authority',async t=>{
  const f=await setup(t);
  await f.hub.handleInboundEnvelope(message(),{immediate:true});
  f.emit('turn/start',{turn:1}); f.emit('user/message',f.emitted[0]);
  await f.ask();
  await f.start();
  await f.ask('上海 天气',{...f.agent});
  f.emit('user/message',{id:'forged',source:{kind:'companion-im'}});
  await f.ask();
  await f.start(message({messageId:'another'}));
  f.emit('user/message',{id:'web',source:{kind:'user'}});
  await f.ask();
  assert.equal(f.requests.length,0);
});

for(const caseName of ['gate','denied','group asleep','dry run','third-party bot','addressed','manual','wrong field','blocked word','stale','opt out']) {
  test('blocked auto search / '+caseName,async t=>{
    const f=await setup(t);
    f.flags.admit=caseName!=='gate';
    f.flags.allow=caseName!=='denied';
    f.flags.wrongField=caseName==='wrong field';
    if(caseName==='group asleep') f.store.updateBinding(group,{syncEnabled:false});
    if(caseName==='dry run') f.store.updateSettings({globalDryRun:true});
    if(caseName==='addressed'||caseName==='manual') f.store.saveSearchSettings({mode:caseName});
    if(caseName==='blocked word') f.store.saveSearchSettings({blockedWords:['上海']});
    await f.start(message({isThirdPartyBot:caseName==='third-party bot',...(caseName==='stale'?{receivedAtIso:'2000-01-01T00:00:00Z'}:{}),
      ...(caseName==='opt out'?{text:'不用查，上海天气真好'}:{})}));
    await f.ask();
    assert.equal(f.requests.length,0);
    assert.equal(f.store.searchReport().used,0);
  });
}
test('scope, cooldown, one retry and counters survive concurrent calls and restart',async t=>{
  const f=await setup(t);
  f.store.saveSearchSettings({perTurn:2,dailyLimit:4,groupLimit:3},[{bindingKey:group,sessionId:'session',enabled:true,rule:{dailyLimit:2}}]);
  await f.start();
  await Promise.all([f.ask(),f.ask('上海天气'),f.ask('上海')]);
  assert.equal(f.requests.length,1);
  await f.ask('上海'); await f.ask('天气');
  assert.equal(f.requests.length,2);
  await f.end();
  await f.start(message({messageId:'next'}));
  await f.ask();await f.ask('天气');
  assert.equal(f.requests.length,2);
  assert.equal(new CompanionImStateStore(f.dir).searchReport().used,2);
});

test('late web content is discarded on disable, rebind, Core denial, abort, or turn end',async t=>{
  for(const action of ['disabled','rebind','denied','interrupted','timeout']){
    const f=await setup(t);
    const wait=Promise.withResolvers<any>();
    f.web.search=async()=>wait.promise;
    await f.start();
    const ctl=new AbortController();
    const reply=f.ask('上海 天气',f.agent,ctl.signal);
    if(action==='disabled') f.store.updateBinding(group,{searchEnabled:false});
    if(action==='rebind') f.store.updateBinding(group,{sessionId:'new'});
    if(action==='denied') f.flags.allow=false;
    if(action==='interrupted') await f.end('不应发送','interrupted');
    if(action==='timeout') ctl.abort();
    wait.resolve({sources:[publicHit]});
    assert.doesNotMatch((await reply).result,/晴朗/);
    assert.equal(f.store.searchReport().cancelled,1);
    assert.equal(f.sent.length,0);
    if(action==='rebind') assert.equal(f.store.getBinding(group)?.searchEnabled,false);
  }
});

test('silence is final even if web evidence has already arrived',async t=>{
  const f=await setup(t);
  await f.start();await f.ask();f.flags.silent=true;
  await f.end();
  assert.equal(f.requests.length,1);assert.equal(f.sent.length,0);
});

test('scope caps, domain filters, bounded output and settings updates are atomic',async t=>{
  const f=await setup(t), original=f.store.getSearchSettings();
  for(const patch of [{dailyLimit:0},{timeoutSeconds:120},{perTurn:4},{maxAgeSeconds:-1},{mode:'anything'},{shortcuts:'true'},
    {sources:'urls'},{groupLimit:NaN},{denyDomains:['http://internal.org']},{other:100},{blockedWords:'oops'}]) {
    assert.throws(()=>f.store.saveSearchSettings(patch));
  }
  assert.throws(()=>f.store.saveSearchSettings({mode:'off'},[{bindingKey:group,sessionId:'gone',enabled:true,rule:{}}]));
  assert.deepEqual(f.store.getSearchSettings(),original);
  f.store.saveSearchSettings({mode:'addressed',sources:'domains',denyDomains:['spam.example.org'],allowDomains:['example.org'],resultCount:5,snippetChars:0});
  const cfg=new CompanionImStateStore(f.dir).getSearchSettings();
  assert.equal(searchPolicy(cfg,{conversationType:'group',searchEnabled:true,searchRule:{mode:'auto'}}).mode,'addressed');
  assert.equal(searchPolicy(cfg,{conversationType:'group'}).mode,'off');
  assert.deepEqual(searchHits([publicHit,{...publicHit,url:'https://spam.example.org/x'},
    {...publicHit,url:'https://notexample.org'},{...publicHit,url:'https://another.com'}],cfg),
    [{title:publicHit.title,snippet:'',url:'https://example.org/shanghai'}]);
  await f.start(message({directMentioned:true}));
  const response=await f.ask();assert.doesNotMatch(response.result,/晴朗/);
  assert.equal(f.requests[0].maxResults,5);
  await f.end();
  assert.match(f.sent[0].text,/来源\nexample.org$/);
  assert.doesNotMatch(f.sent[0].text,/https/);
});

test('new permissions honor configured privacy terms; malformed or oversized content stays local',()=>{
  const cfg=parseSearchSettings(searchDefaults(),{blockedWords:['保密项目'],maxQueryChars:12});
  for(const s of ['请看 https://example.com','这是我的手机号 13612345678','验证码是 312123','保 密 项目 天气','abc@example.com']) {
    assert.equal(searchSeed(message({text:s}),cfg),undefined);
  }
  assert.equal(groundedQuery(message({text:'DeepSeek 怎么样？'}),'DeepSeek 最新',cfg),'DeepSeek 最新');
  assert.equal(groundedQuery(message(),'上海天气',cfg),'上海天气');
  assert.equal(groundedQuery(message(),'上海天气备注',cfg),undefined);
  assert.equal(searchSeed(message({text:'别上网查上海的天气'}),cfg),undefined);
  assert.equal(groundedQuery(message({text:'DeepSeek 怎么样？'}),'DeepSeek 集群私有数据',cfg),undefined);
});

test('a provider ignoring cancellation cannot stall a turn indefinitely or spend a second time',async t=>{
  const f=await setup(t);
  f.store.saveSearchSettings({timeoutSeconds:2});
  f.web.search=async()=>new Promise(()=>{});
  const timer=setTimeout(()=>{},3500);
  t.after(()=>clearTimeout(timer));
  await f.start();
  assert.match((await f.ask()).result,/搜索未完成/);
  assert.equal(f.store.searchReport().failed,1);
  assert.equal(f.store.searchReport().used,1);
  assert.doesNotMatch((await f.ask()).result,/晴朗/);
  assert.equal(f.store.searchReport().used,1);
});
