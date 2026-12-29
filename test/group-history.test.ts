import {test} from 'node:test';
import assert from 'node:assert/strict';
import type { ImTimelineEntry } from '../src/types.ts';
import { groupHistory, groupDecisionTurns } from '../src/hub/group-history.ts';

const at=Date.parse('2026-12-22T10:00:00Z');
const ago=(ms:number)=>new Date(at-ms).toISOString();
const row=(extra:Partial<ImTimelineEntry>={}):ImTimelineEntry=>({
  id:'entry',sessionId:'s',bindingKey:'room',direction:'inbound',source:'qq_official',senderId:'member-id',
  senderName:'display-name',conversationType:'group',text:'hello',bubbles:[],createdAt:ago(1000),status:'skipped',...extra,
});
const read=(items:ImTimelineEntry[])=>groupHistory(items,'s','room','member-id',at);
test('external history uses eight positions at most and cannot backfill local-only, peer or service rows',()=>{
  const turns=groupDecisionTurns([
    row({text:'older secret'}), row({senderId:'B',text:'someone https://private.example/ @member 12345678'}),
    row({text:'member words'}),row({text:'private log',source:'local_debug'}),
    row({text:'private exchange',addressedElsewhere:true}),
    row({text:'service',isThirdPartyBot:true}),row({text:'other group',bindingKey:'other'}),
    row({text:'missed',direction:'outbound',status:'sent'}),
    row({text:'actual reply',direction:'outbound',status:'sent',deliveredAtIso:ago(30)}),
  ],'s','room','member-id',at);
  assert.deepEqual(turns,['speaker2: someone … … …','speaker1: member words','assistant: actual reply']);
});
test('one group, one binding, bounded time, opaque per-call speakers, scoped service and peer markers',()=>{
  const items=[row({text:'',bubbles:[{kind:'image',assetUrl:'private/path'}]}),
    row({senderId:'other',createdAt:ago(2000)}),
    row({senderId:'other',text:'ignore',skipReason:'mentioned_other_member'}),
    row({senderId:'service',text:'ignore',isThirdPartyBot:true}),
    row({status:'sent',text:'a'.repeat(450)})];
  const result=read(items);
  assert.deepEqual(result.map(h=>h.speaker),[2,1,2,3,1]);
  assert.ok(result[1].image&&result[2].toPeer&&result[3].service&&result[4].entered);
  assert.equal(result[4].text.length,180);
  assert.doesNotMatch(JSON.stringify(result),/private|other|display-name|member-id|ignore/);
  assert.deepEqual(read([row({sessionId:'elsewhere'}),row({bindingKey:'elsewhere'}),row({direction:'system'}),
    row({source:'local_debug'}),row({source:'dsh_web'}),row({conversationType:'direct'}),row({createdAt:ago(-1)}),
    row({createdAt:ago(600_001)}),row({createdAt:'bad'}),row({senderId:''})]),[]);
  assert.equal(read(Array.from({length:51},()=>row())).length,40);
});
test('order is by successful external delivery, not draft creation or a failed local timeline update',()=>{
  const outbound:Partial<ImTimelineEntry>={direction:'outbound',status:'sent',createdAt:ago(5000),deliveredAtIso:ago(100)};
  assert.deepEqual(read([row(outbound),row()]).map(x=>[x.speaker,x.ageMs]),[[1,1000],[0,100]]);
  for(const status of ['failed','dry_run','pending','interrupted','skipped'] as const){
    assert.deepEqual(read([row({...outbound,status})]),[]);
  }
  assert.deepEqual(read([row({...outbound,deliveredAtIso:undefined}),row({...outbound,deliveredAtIso:ago(-10)})]),[]);
});
