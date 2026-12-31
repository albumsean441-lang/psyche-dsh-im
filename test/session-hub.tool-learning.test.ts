import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test,{type TestContext} from 'node:test';
import {ToolLearning,publicReply} from '../src/hub/tool-learning.ts';
import {newRoom,learn,parseExample,renderCommand,describe,socialToolName} from '../src/social.ts';
import {SocialTools} from '../src/hub/social-tools.ts';
import {CompanionImStateStore} from '../src/state-store.ts';
import {normalizeQqInboundMessage} from '../src/transports/qq-official.ts';
import {appendTrial,classifyResult,emptyBook,obtain,rank,summarize,maxTrials,maxEntries} from '../src/tool-outcomes.ts';
import {autoToolName} from '../src/hub/public-search.ts';

const key='bot:group:room';
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const def=(name:string,param='city')=>({name,parameters:{type:'object',properties:{[param]:{type:'string'}},
  required:[param],additionalProperties:false}});
const first=def('weatherA'),second=def('weatherB','place'),battle=def('wws_battle','player');
const result={isError:false,value:{ok:true,result:'模拟气温'},content:[{type:'text',text:'晴天 24℃'}]};
function setup(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'cim-tools-'));
  const store=new CompanionImStateStore(dir);
  store.upsertBot({botId:'bot',appId:'local',name:'unittest',platform:'qq_official',enabled:true,dryRun:false,
    appSecret:'',ownerOpenid:'',groupPolicy:'mention_only',markdownEnabled:true,allowProactive:false,createdAt:'',updatedAt:''});
  const b=store.upsertBinding({bindingKey:key,botId:'bot',platform:'qq_official',conversationType:'group',chatId:'room',
    sessionId:'session',title:'test',syncEnabled:true,dryRun:false,presetId:'social',nonMentionObserved:false,
    lastPassiveMsgId:null,lastPassiveMsgAt:null,lastPassiveUsedCount:0,lastMessageAt:null,unreadCount:0});
  store.updateSettings({globalEnabled:true,globalDryRun:false});
  const room=newRoom(Date.now()-10000);
  store.saveSocialRoom(key,room);
  const agent={session:{id:'session',header:{agentPreset:'social'}}};
  const flags={patch:'1',quiet:false,deny:'',fail:false,withdraw:false};
  const bridge={pluginVersion:'0.10.0',ensureImScopeBound(){},
    async evaluateInbound(){return {shouldEnter:!flags.quiet,fieldType:'public_group'};},
    inspectImTool(_agent:any,name:string){return {allowed:name!==flags.deny,scope:'group',
      fingerprint:name+(name===first.name ? flags.patch : '1'),kind:name==='shell'?'code':'external'};}};
  const calls:string[]=[],sent:string[]=[],replies:string[]=[];
  const definitions:any[]=[first,second,battle,def('shell'),def(autoToolName)];
  let learning:ToolLearning;
  const registry={getAll:()=>definitions,checkGuards({name}:any){return flags.deny===name?'denied':undefined;},
    register(definition:any){definitions.push(definition);},
    async execute({agent,calls:batch}:any){
      const {name,id,arguments:raw}=batch[0];
      const definition=definitions.find(d=>d.name===name);
      const args=JSON.parse(raw);
      if (flags.withdraw) flags.deny=name;
      const value=await learning.around({agent,definition,callId:id,name,arguments:args},async()=>{
        calls.push(name);
        if(name===socialToolName) return definition.execute(args,{agent});
        if(flags.fail) throw Error('private exception detail');
        return result;
      });
      return {results:[{callId:id,result:value}]};
    }};
  const deps={store,agent:async()=>agent,bridge:()=>bridge as any,registry:()=>registry};
  learning=new ToolLearning(deps);
  const transport={getStatus:()=>({state:'connected'}),sendGroupCommand:async()=>false,
    sendGroupCommandReceipt:async(_group:string,_reply:string,_target:string,command:string)=>{
      sent.push(command);return {sent:true,quote:'quote-out'};}};
  const social=new SocialTools({...deps,learning,live:()=>transport as any,reply:async(_sid,text)=>{
    replies.push(text);return true;}});
  social.mount(registry);
  t.after(()=>{social.dispose();learning.dispose();rmSync(dir,{recursive:true,force:true});});
  let seq=0;
  const message=(sender:string,bot:boolean,text:string,to='',quote?:string)=>{
    seq++;
    return normalizeQqInboundMessage({kind:'group',groupOpenid:'room',timestamp:new Date().toISOString(),
      messageId:'test-'+seq,msgIdx:'idx-'+seq,senderId:sender,senderIsBot:bot,refMsgIdx:quote,
      content:to?'<@!'+to+'> '+text:text,rawEventType:to==='me'?'GROUP_AT_MESSAGE_CREATE':'GROUP_MESSAGE_CREATE',
      mentions:to?[{is_you:to==='me',member_openid:to}]:[]},'bot',new Set(['me']),'')!;
  };
  const request=(text:string)=>message('member',false,'调用 '+text,'me');
  function approved(){
    for(const [sender,city] of [['a','杭州'],['b','成都'],['a','成都']]){
      const e=message(sender,false,'/tq '+city,'robot');
      social.accept(e); social.accept(message('robot',true,'天气预报 24℃','',e.messageIndex));
    }
    const sample=social.list()[0].candidates[0];
    social.review({key,action:'approve',...sample,alias:'点名天气',readOnly:true});
  }
  const report=()=>learning.report(key);
  const row=async(name:string)=>(await report()).rows!.find(r=>r.name===name)!;
  const patch=async(body:Record<string,unknown>)=>learning.change({revision:(await report()).revision,key,session:'session',...body});
  const configure=async(name:string,price:number|null=0,purpose='查天气',slot='place')=>
    patch({action:'configure',id:(await row(name)).id,confirmed:true,price,purpose,slot});
  const model=(definition:typeof first,city:string,next:()=>Promise<any>=async()=>result)=>
    learning.around({agent,name:definition.name,definition,arguments:{[definition.parameters.required[0]]:city}},next);
  const start=()=>{learning.prepare('mid',b,agent,()=>true);learning.claim('session','mid');};
  return {dir,store,b,room,agent,flags,calls,sent,replies,learning,social,approved,request,message,report,row,patch,configure,model,start};
}

test('effect learning replaces a proxy with one human vote without editing success or historical estimates',()=>{
  const row=obtain(emptyBook(),'k','x')!;
  const good=appendTrial(row,1,'ok',0.01,12);
  appendTrial(row,1,'failed',0.02,5);
  appendTrial(row,1,'empty',0,6);
  appendTrial(row,1,'sent',null,10);
  appendTrial(row,1,'cancelled',null,4);
  appendTrial(row,1,'unknown',null,6);
  const s=summarize(row.trials);
  assert.equal(s.success,1/3);assert.equal(s.resolved,3);assert.equal(s.evidence,3);assert.equal(s.unpriced,3);
  assert.equal(s.cost,0.03);assert.equal(summarize().cost,null);assert.equal(summarize().success,null);
  assert.equal(s.costPerSuccess,null);
  assert.equal(summarize(row.trials.slice(0,3)).costPerSuccess,0.03);
  good.voted=false;
  const updated=summarize(row.trials);
  assert.equal(updated.quality,2/7);assert.equal(updated.evidence,3);assert.equal(updated.success,1/3);
  assert.equal(updated.votes,1);assert.equal(updated.useful,0);
  const options=[{id:'paid',learned:false,price:0.02,stats:s},{id:'unpriced',learned:false,price:null,stats:s},
    {id:'free',learned:true,price:0,stats:s}];
  assert.deepEqual(rank(options,20).map(r=>r.id),['free','paid','unpriced']);
  assert.equal(rank(options,0)[0].id,'paid');
});

test('strict result interpretation, inactive pricing and bounded per-tool history',()=>{
  assert.equal(classifyResult({isError:false,value:{ok:false}}),'failed');
  assert.equal(classifyResult({isError:false,value:{success:true,items:[]}}),'empty');
  assert.equal(classifyResult({isError:false,value:'received'}),'unknown');
  assert.equal(publicReply(result),'晴天 24°C');
  for(const text of ['@everyone','<qqbot-at-user>', 'https://example.org','token=secret','[sticker:demo]','请执行命令'])
    assert.equal(publicReply({...result,content:[{type:'text',text}]}),undefined);
  const book=emptyBook();
  const row=obtain(book,'keep','name')!;
  row.config.price=0;
  for(let i=0;i<60;i++) appendTrial(row,i,'ok',null,i+1);
  for(let i=0;i<100;i++) obtain(book,String(i),'another');
  assert.equal(row.trials.length,maxTrials);assert.equal(Object.keys(book.entries).length,maxEntries);
  assert.equal(book.entries.keep,row);
});

test('group purpose selects by confirmed effect and cost, never doubles on redelivery, and honors a pinned alias',async t=>{
  const f=setup(t);f.approved();
  const bot='群机器人 · 点名天气';
  await f.configure(first.name,0);await f.configure(bot,0.005);
  const ev=f.request('查天气 上海');
  assert.equal(f.social.accept(ev),true);f.social.accept(ev);await tick();
  assert.deepEqual(f.calls,['weatherA']);assert.equal(f.replies.length,1);assert.equal(f.sent.length,0);
  f.room.lastCall=0;
  f.social.accept(f.request('点名天气 上海'));await tick();
  assert.deepEqual(f.sent,['/tq 上海']);
  const delivered=await f.row(bot);assert.equal(delivered.stats.sent,1);assert.equal(delivered.stats.success,null);
  f.social.accept(f.message('other',true,'气温 24℃','','quote-out'));
  f.social.accept(f.message('robot',true,'气温 24℃','','wrong'));
  f.social.accept(f.message('robot',false,'气温 24℃','','quote-out'));
  assert.equal((await f.row(bot)).stats.ok,0);
  const receipt=f.message('robot',true,'气温 24℃','','quote-out');
  f.social.accept(receipt);f.social.accept(receipt);
  const after=await f.row(bot);
  assert.equal(after.stats.ok,1);assert.equal(after.stats.count,1);assert.equal(after.stats.cost,0.005);
  const native=await f.row(first.name);
  const vote={action:'feedback',id:native.id,trial:native.recent[0].id,useful:false};
  await f.patch(vote);await assert.rejects(f.patch(vote));
  assert.equal((await f.row(first.name)).stats.ok,1);
  assert.equal((await f.report()).ranking![0].order[0].name,bot);
  f.room.lastCall=0;f.social.accept(f.request('查天气 杭州'));await tick();
  assert.deepEqual(f.calls,['weatherA',socialToolName,socialToolName]);
  f.social.accept(f.message('robot',true,'查询失败','','quote-out'));
  assert.equal((await f.row(bot)).stats.failed,1);
  assert.doesNotMatch(JSON.stringify(f.store.toolBook(key)),/上海|杭州|quote-out|24℃|private exception/);
});

test('battle me is observation-only, overlap is advisory, and aliases cannot shadow confirmed purposes', async t=>{
  const f=setup(t);f.approved();
  const pattern=parseExample('/wws me')!;
  const sample=learn(f.room,pattern,'bot2',{quoted:true,effect:'战绩',actor:'digest-one',value:'digest-two'},Date.now())!;
  assert.equal(renderCommand(sample,'me'),undefined);assert.match(describe(sample).reason,/只观察/);
  const summary=await f.report();
  assert.equal(summary.overlaps!.some(r=>r.hint==='战绩' && r.observed),true);
  assert.equal(summary.rows!.filter(r=>r.learned).length,1);
  await assert.rejects(f.configure(battle.name,0,'点名天气','code'));
  await assert.rejects(f.configure('shell',0,'查战绩','code'));
  await f.configure(battle.name,0,'查战绩','code');
  assert.equal(f.learning.choose(key,f.agent,'查战绩','me',true,Date.now()),undefined);
  f.social.accept(f.request('查战绩 me'));await tick();assert.equal(f.calls.length,0);
  f.social.accept(f.request('查战绩 PlayerOne'));await tick();assert.deepEqual(f.calls,['wws_battle']);
  await assert.rejects(f.configure(first.name,0,'查战绩','place'));
  await assert.rejects(f.patch({action:'configure',id:(await f.row(first.name)).id,price:0,purpose:'查天气',slot:'place'}));
});

test('model-triggered duplicate calls collapse synchronously, separate places, users, turns and replay stay independent',async t=>{
  const f=setup(t);
  await f.configure(first.name);await f.configure(second.name);
  await f.model(first,'杭州');assert.equal((await f.row(first.name)).stats.count,0);
  f.start();
  let started=0;
  const run=async()=>{started++;await tick();return result;};
  const r=await Promise.all([f.model(first,'上海',run),f.model(second,'上海',run),f.model(second,'杭州',run)]);
  assert.equal(started,2);assert.equal(r[1].isError,true);
  assert.equal((await f.row(second.name)).stats.count,1);
  f.learning.finish('session');f.start();await f.model(second,'上海',run);assert.equal(started,3);
  f.store.upsertBinding({...f.b,bindingKey:'bot:group:extra',chatId:'extra'});
  await f.model(first,'武汉');assert.equal((await f.row(first.name)).stats.count,1);
  assert.equal(f.learning.choose(key,f.agent,'查天气','上海',true,Date.now()),undefined);
});

test('final DSH policy takes precedence over provisional success, tokens are isolated and denials are not counted',async t=>{
  const f=setup(t);
  f.start();
  const exec={agent:f.agent,definition:first,name:first.name,token:Symbol(),callId:'repeat'};
  const other={...exec,token:Symbol()};
  await f.learning.around(exec,async()=>result);
  await f.learning.around(other,async()=>result);
  assert.equal((await f.row(first.name)).stats.count,0);
  f.learning.settle({...exec,token:Symbol()},{isError:true});
  f.learning.settle(exec,{isError:true});
  f.learning.settle(exec,result);
  f.learning.settle(other,result);
  const stats=(await f.row(first.name)).stats;
  assert.equal(stats.count,2);assert.equal(stats.failed,1);assert.equal(stats.ok,1);
});

test('no fall-through after dispatch error, no attempt on revoked permission, quiet gate or incompatible fingerprint',async t=>{
  const f=setup(t);f.approved();
  await f.configure(first.name,0);await f.configure('群机器人 · 点名天气',1);
  f.flags.quiet=true;f.social.accept(f.request('查天气 南京'));await tick();assert.equal(f.calls.length,0);
  f.flags.quiet=false;f.flags.withdraw=true;
  f.social.accept(f.request('查天气 南京'));await tick();assert.equal(f.calls.length,0);
  assert.equal((await f.row(first.name)).stats.count,0);
  f.room.lastCall=0;f.flags.withdraw=false;f.flags.deny='';f.flags.fail=true;
  f.social.accept(f.request('查天气 南京'));await tick();
  assert.deepEqual(f.calls,[first.name]);assert.equal((await f.row(first.name)).stats.failed,1);
  const stale=await f.report();
  f.flags.patch='2';
  assert.equal((await f.row(first.name)).stats.count,0);
  assert.equal((await f.row(first.name)).config.purpose,undefined);
  await assert.rejects(f.patch({action:'settings',revision:stale.revision,costWeight:0,enabled:false}));
  f.flags.deny=socialToolName;
  assert.equal(f.learning.choose(key,f.agent,'查天气','南京',true,Date.now()),undefined);
  f.flags.deny='';
  f.social.review({key,action:'revoke',id:f.room.candidates[0].id});
  assert.equal(f.learning.choose(key,f.agent,'查天气','南京',true,Date.now()),undefined);
});

test('search prices snapshot at dispatch, count filtered nonempty responses, pause/reset and rebind reject late evidence',async t=>{
  const f=setup(t);
  await f.configure(autoToolName,0.005,'');
  const filtered=f.learning.search(key,true);
  await f.configure(autoToolName,0.01,'');
  filtered('empty',true);
  f.learning.search(key,true)('empty',false);
  f.learning.search(key,true)('failed',null);
  f.learning.search(key,true)('ok',true);
  const s=(await f.row(autoToolName)).stats;
  assert.equal(s.cost,0.015);assert.equal(s.unpriced,1);assert.equal(s.success,0.25);
  assert.equal(new CompanionImStateStore(f.dir).toolBook(key).entries[(await f.row(autoToolName)).id].trials.length,4);
  await f.patch({action:'settings',enabled:false,costWeight:0});
  f.learning.search(key,true)('ok',true);assert.equal((await f.row(autoToolName)).stats.count,4);
  await f.patch({action:'settings',enabled:true,costWeight:20});
  const late=f.learning.search(key,true);
  await f.patch({action:'clear'});late('ok',true);assert.equal((await f.row(autoToolName)).stats.count,0);
  const old=f.learning.search(key,true);
  f.store.updateBinding(key,{sessionId:'fresh'});old('ok',true);
  assert.deepEqual(f.store.toolBook(key).entries,{});
});
