import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeQqInboundMessage } from '../src/transports/qq-official.ts';
import { GroupPeerTracker } from '../src/hub/group-peers.ts';
import type { ImBindingRecord } from '../src/types.ts';

const binding = {platform:'qq_official',conversationType:'group', botId:'bot', chatId:'g', sessionId:'s',dryRun:false} as ImBindingRecord;
const now = Date.now();
const msg = (senderId:string, n:number, extra:Record<string,unknown>={}) => normalizeQqInboundMessage({
  groupOpenid:'g',senderId,senderIsBot:false,messageId:'m'+n,msgIdx:'i'+n,
  content:'@小明 这只是正文',timestamp:new Date(now+n).toISOString(), ...extra,
}, 'bot', new Set(['me']), '')!;

test('mentions need structured peer evidence, exclude bots/all/self, collapse duplicates, omit bodies', () => {
  const tracker = new GroupPeerTracker();
  assert.equal(tracker.observe(msg('one',1),binding,false),undefined);
  const signal = tracker.observe(msg('two',2,{mentions:[
    {id:'one'}, {member_openid:'one'}, {id:'unknown'}, {member_openid:'me'},
    {member_openid:'bot2',bot:true}, {member_openid:'all',scope:'all'}, {member_openid:'two'},
    {member_openid:'three',member_nickname:'小林'},
  ]}),binding,false)!;
  assert.deepEqual(signal.targets.map(t => t.id), ['one','three']);
  assert.equal(signal.targets[1].name,'小林');
  assert.doesNotMatch(JSON.stringify(signal),/正文|小明|replyTo|qqEvent/);
  assert.equal(tracker.observe(msg('bot2',3,{mentions:[{id:'one'}]}),binding,false),undefined);
});

test('quoted message index must uniquely name a same-session earlier user, not a passive message ID', () => {
  const tracker = new GroupPeerTracker();
  const first = msg('one',1);
  tracker.observe(first,binding,false);
  tracker.observe(first,binding,false);
  const quote = msg('two',2,{refMsgIdx:'i1',mentions:[{member_openid:'one'}]});
  assert.deepEqual(tracker.observe(quote,binding,false)?.targets.map(t=>t.kind),['reply']);
  assert.equal(tracker.observe(msg('two',3,{refMsgIdx:'m1'}),binding,false),undefined);
  assert.equal(tracker.observe(msg('two',4,{refMsgIdx:'i1'}),{...binding,sessionId:'new'},false),undefined);
  assert.equal(tracker.observe(msg('two',5,{refMsgIdx:'i1'}),{...binding,chatId:'h'},false),undefined);
  tracker.observe(msg('three',6,{msgIdx:'i1'}),binding,false);
  assert.equal(tracker.observe(msg('two',7,{refMsgIdx:'i1'}),binding,false),undefined);
  tracker.observe(msg('robot',8,{senderIsBot:true}),binding,true);
  assert.equal(tracker.observe(msg('two',9,{refMsgIdx:'i8'}),binding,false),undefined);
});

test('filter synthetic, disabled, expired, self and service traffic', () => {
  const tracker = new GroupPeerTracker();
  const e = msg('one',1,{mentions:[{member_openid:'two'}]});
  assert.equal(tracker.observe({...e,qqEvent:undefined},binding,false),undefined);
  assert.equal(tracker.observe({...e,conversationType:'direct'},binding,false),undefined);
  assert.equal(tracker.observe(e,{...binding,dryRun:true},false),undefined);
  assert.equal(tracker.observe(e,binding,true),undefined);
  assert.equal(tracker.observe(e,binding,false,now+90_000_000),undefined);
  tracker.observe(msg('two',2),binding,false);
  assert.equal(tracker.observe(msg('two',3,{refMsgIdx:'i2'}),binding,false),undefined);
});
