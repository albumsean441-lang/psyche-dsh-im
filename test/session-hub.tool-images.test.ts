import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test, {type TestContext} from 'node:test';
import { CompanionImStateStore } from '../src/state-store.ts';
import { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import { CompanionSseBus } from '../src/hub/sse-bus.ts';
import type { ToolImageRequest } from '../src/hub/tool-images.ts';
import type { CompanionInboundEnvelope as Inbound } from '../src/types.ts';

const key='bot:group:room';
const jpeg=Buffer.from([255,216,255,218,0,8,1,1,0,0,63,0,9,255,217]);
async function setup(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'cim-tool-media-'));
  const store=new CompanionImStateStore(dir);
  const sends:any[]=[],messages:any[]=[];
  const agent={session:{id:'sid',header:{agentPreset:'social'}},followup:async(m:any)=>{messages.push(m);}};
  let receive!:(msg:Inbound)=>void;
  const flags={silent:false,admit:true};
  const receipt:any={ok:true,providerMessageId:'success',usedPassiveWindow:true};
  const transport={getStatus:()=>({state:'connected'}),start:async()=>{},stop:async()=>{},
    onInbound(fn:typeof receive){receive=fn;return ()=>{};},onStatus(){return ()=>{};},
    async sendSegment(target:unknown,segment:unknown) {sends.push({target,segment});return receipt;}};
  const bridge={pluginVersion:'0.10.0',contractVersion:1,ensureImScopeBound(){},consumeSilence:()=>flags.silent,
    isTurnSilent:(sid:string,turn:number)=>sid==='sid'&&turn===3&&flags.silent,
    subscribeEvents:()=>()=>{},setOutboxTransport:()=>()=>{},async evaluateInbound(){
      return {shouldEnter:flags.admit,fieldType:'public_group'};
    }};
  const hub=new CompanionSessionHub({
    config:{dataDir:dir,workspaceDir:dir,ownerPresetId:'owner',socialPresetId:'social'},
    media:new CompanionMediaPipeline(store),sse:new CompanionSseBus(0),store,bridge:bridge as any,
    dshCtx:{get:(name:string)=>name==='agents'?{get:()=>agent}:undefined},transportFactory:()=>transport as any,
    debounceWindowMs:0,pacingScale:0,logger:{warn(){}},
  });
  t.after(async()=>{await hub.dispose();rmSync(dir,{recursive:true,force:true});});
  hub.upsertBot({botId:'bot',enabled:true,dryRun:false,groupPolicy:'allow_interject'});
  await hub.startBot('bot');
  hub.bindExistingSession({botId:'bot',sessionId:'sid',chatId:'room',conversationType:'group',syncEnabled:true,dryRun:false});
  const emit=(type:string,data:any)=>hub.onSessionEvent('sid',{type,data});
  const start=async(patch:Partial<Inbound>={})=>{
    const e:Inbound={platform:'qq_official',botId:'bot',chatId:'room',conversationType:'group',senderId:'actor',
      messageId:'source',senderName:'Captain',text:'发我战绩图',directMentioned:true,receivedAtIso:new Date().toISOString(),...patch};
    const n=messages.length;receive(e);await new Promise(resolve=>setImmediate(resolve));
    const id=messages[n]?.id;
    if(id){
      emit('turn/start',{turn:3});
      emit('user/message',messages[n]);
      emit('user/message',{id:'time',source:{kind:'time-context'}});
    }
    return {inputId:id,sessionId:'sid',messageId:e.messageId!,tool:'wows_player',mimeType:'image/jpeg',
      bytes:jpeg,valid:()=>true,signal:new AbortController().signal} satisfies ToolImageRequest;
  };
  const call=(req:ToolImageRequest,opts:object={})=>hub.toolImages.around({
    agent,name:'wows_player',definition:{name:'wows_player'},arguments:{image:true},...opts},()=>hub.deliverToolImage(req));
  return {hub,store,sends,messages,agent,flags,receipt,emit,start,call};
}

test('only a real admitted QQ dispatch can deliver one JPEG, record the actual receipt and charge one passive slot',async t=>{
  const f=await setup(t), req=await f.start();
  assert.ok(req.inputId.startsWith('cim_'));
  assert.equal((await f.hub.deliverToolImage(req)).status,'skipped');
  const results=await Promise.all([f.call(req),f.call(req)]);
  assert.deepEqual(results.map(r=>r.status),['sent','skipped']);
  assert.equal(f.sends.length,1);
  const [{target,segment}]=f.sends;
  assert.equal(target.chatId,'room');assert.equal(target.passiveMsgId,'source');
  assert.equal(target.requirePassiveImage,true);assert.equal(target.passiveRepliesUsed,0);
  assert.equal(segment.kind,'image');assert.deepEqual(readFileSync(segment.localPath),jpeg);
  assert.equal(f.store.getBinding(key)?.lastPassiveUsedCount,1);
  const entry=f.store.getTimeline('sid').at(-1)!;
  assert.equal(entry.source,'tool_reply');assert.equal(entry.status,'sent');
  assert.equal(entry.bubbles[0].providerMessageId,'success');
  assert.match(entry.bubbles[0].assetUrl!,/assets\/media\/.+\.jpg$/);
  assert.equal(f.messages.length,1);
});

test('malformed media, spoofed identifiers, non-tool callers, revoked guards and cancelled dispatches cannot send',async t=>{
  const f=await setup(t),req=await f.start();
  for(const patch of [{inputId:'fake'},{messageId:'fake'},{sessionId:'fake'},{tool:'other'},{mimeType:'image/png'},
      {bytes:Buffer.alloc(8*1024*1024+1)},{bytes:Buffer.from([255,216,255,217])},{bytes:jpeg.subarray(0,-1)},
      {valid:()=>false},{valid:()=>{throw Error('expired');}},{signal:AbortSignal.abort()}]){
    assert.equal((await f.call({...req,...patch} as ToolImageRequest)).status,'skipped');
  }
  for(const patch of [{agent:{session:{id:'sid'}}},{parent:{}},{name:'wows_binding'},{arguments:{}},{signal:AbortSignal.abort()}])
    assert.equal((await f.call(req,patch)).status,'skipped');
  let valid=0;
  assert.equal((await f.call({...req,valid:()=>++valid===1})).status,'skipped');
  assert.equal(f.sends.length,0);assert.equal(f.store.getBinding(key)?.lastPassiveUsedCount,0);
});

test('silence, sync, dry-run, passive cap, stale windows and replacement inputs veto card delivery',async t=>{
  const f=await setup(t),req=await f.start();
  const check=async()=>assert.equal((await f.call(req)).status,'skipped');
  f.flags.silent=true;await check();f.flags.silent=false;
  f.store.updateSettings({globalDryRun:true});await check();f.store.updateSettings({globalDryRun:false});
  f.store.updateBinding(key,{syncEnabled:false});await check();f.store.updateBinding(key,{syncEnabled:true});
  f.store.updateBinding(key,{lastPassiveUsedCount:5});await check();f.store.updateBinding(key,{lastPassiveUsedCount:0});
  const at=f.store.getBinding(key)!.lastPassiveMsgAt;
  f.store.updateBinding(key,{lastPassiveMsgAt:Date.now()-600000});await check();f.store.updateBinding(key,{lastPassiveMsgAt:at});
  f.store.updateBinding(key,{lastPassiveMsgId:'another'});await check();f.store.updateBinding(key,{lastPassiveMsgId:'source'});
  f.emit('turn/end',{turn:3});f.emit('user/message',f.messages[0]);await check();
  f.flags.admit=false;const rejected=await f.start({messageId:'rejected'});assert.equal(rejected.inputId,undefined);
  assert.equal(f.sends.length,0);
});

test('old QQ events, nested tools and detached work after a WWS dispatch cannot deliver',async t=>{
  const f=await setup(t);
  const old=await f.start({messageId:'old',receivedAtIso:new Date(Date.now()-130000).toISOString()});
  assert.equal((await f.call(old)).status,'skipped');
  f.emit('turn/end',{turn:3});
  const req=await f.start();
  const exec={agent:f.agent,name:'wows_player',definition:{name:'wows_player'},arguments:{image:true}};
  let detach!:Promise<string>;
  await f.hub.toolImages.around(exec,async()=>{
    assert.equal((await f.call(req,{parent:exec})).status,'skipped');
    detach=new Promise(resolve=>setImmediate(async()=>resolve((await f.hub.deliverToolImage(req)).status)));
  });
  assert.equal(await detach,'skipped');
  assert.equal(f.sends.length,0);
  assert.equal((await f.call(req)).status,'sent');
});

test('degradation, proactive fallback and missing receipt never count as image success, failures cannot retry',async t=>{
  const f=await setup(t);
  for(const [i,patch] of [{ok:false},{degradedToText:true},{usedPassiveWindow:false},{providerMessageId:undefined}].entries()){
    const req=await f.start({messageId:'request-'+i});
    Object.assign(f.receipt,{ok:true,providerMessageId:'ok',usedPassiveWindow:true,degradedToText:false},patch);
    assert.equal((await f.call(req)).status,'failed');
    assert.equal((await f.call(req)).status,'skipped');
    assert.equal(f.store.getTimeline('sid').at(-1)?.bubbles[0].delivered,false);
    f.emit('turn/end',{turn:3});
  }
  assert.equal(f.sends.length,4);
});
