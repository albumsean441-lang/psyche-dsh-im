import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate as drain } from 'node:timers/promises';
import { QqOfficialTransport } from '../src/transports/qq-official.ts';
import { CompanionSessionHub } from '../src/hub/session-hub.ts';
import type { CompanionInboundEnvelope, ImBotRecord, InboundMediaAttachment } from '../src/types.ts';
import type { CompanionMediaPipeline } from '../src/transports/media-pipeline.ts';

function harness(t: TestContext, fetch: CompanionMediaPipeline['prefetchInboundAttachments']) {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:10000 });
  const signal = new AbortController();
  const transport = new QqOfficialTransport({
    config:{ botId:'test', ownerOpenid:'' } as ImBotRecord,
    media:{ prefetchInboundAttachments:fetch } as CompanionMediaPipeline,
  });
  const seen: string[] = [];
  transport.onInbound(e => seen.push(e.messageId!));
  const send = (id:string, room='one', image=false) => (transport as any).handleRawInbound({
    kind:'group', groupOpenid:room, author:{ id:'author' }, id, content:image?'':'图里是什么意思？',
    attachments:image?[{content_type:'image/png', url:'https://gchat.qpic.cn/'+id}]:[],
  }, signal.signal);
  t.after(async () => { signal.abort(); await transport.stop(); });
  return { send, seen, transport, signal };
}

function burstHub(delay: (input:any) => Promise<number>) {
  const seen: CompanionInboundEnvelope[] = [];
  const hub = Object.create(CompanionSessionHub.prototype);
  const store = { getSettings:()=>({globalEnabled:true}), getBot:()=>({}), getBinding:()=>undefined,
    resolveAlias:()=>undefined };
  Object.assign(hub, { store, pendingBursts:new Map(), liveSearches:new WeakMap(), liveInputs:new WeakMap(), attachBridgeIfReady:()=>{},
    resolveBridge:()=>({ debounceDelay:delay }),
    enqueueBurst:async (_:string,parts:CompanionInboundEnvelope[])=>seen.push(hub.mergeBurst(parts)) });
  return { hub, seen };
}

test('a slow photo cannot overtake or follow its own caption and never blocks another room', async t => {
  const photo = Promise.withResolvers<InboundMediaAttachment[]>();
  const { send, seen, transport } = harness(t, () => photo.promise);
  const batches = burstHub(async i => {
    if (i.parts.length===1) return i.lastHasImage ? 1850 : 650;
    assert.equal(i.elapsedMs, 1100);
    return 650;
  });
  transport.onInbound((e, arrivedAtMs) => {
    if (e.chatId==='one') void batches.hub.handleInboundEnvelope(e,{ arrivedAtMs });
  });
  await send('image','one',true);
  t.mock.timers.tick(1100);
  await send('caption');
  await send('other','two');
  assert.deepEqual(seen,['other']);
  t.mock.timers.tick(1000);
  photo.resolve([{kind:'image',localPath:'cached.png'}]);
  await drain();
  assert.deepEqual(seen,['other','image','caption']);
  t.mock.timers.tick(1);
  assert.equal(batches.seen.length,1);
  assert.equal(batches.seen[0].attachments?.[0].localPath,'cached.png');
  assert.equal(batches.seen[0].text,'图里是什么意思？');
  assert.equal(batches.seen[0].messageId,'caption');
});

test('downloads run concurrently and a timeout releases the room once even for an uncooperative downloader', async t => {
  const slow = Promise.withResolvers<InboundMediaAttachment[]>();
  const calls: string[] = [];
  const { send, seen, transport } = harness(t, async atts => {
    calls.push(atts[0].url!);
    if (calls.length===1) return slow.promise;
    throw new Error('offline download error');
  });
  await send('first','one',true);
  t.mock.timers.tick(700);
  await send('second','one',true);
  await send('third');
  await drain();
  assert.equal(calls.length,2);
  assert.deepEqual(seen,[]);
  t.mock.timers.tick(2300);
  assert.deepEqual(seen,[]);
  t.mock.timers.tick(12000);
  assert.deepEqual(seen,['first','second','third']);
  slow.resolve([{kind:'image'}]);
  await drain();
  t.mock.timers.tick(15000);
  assert.deepEqual(seen,['first','second','third']);
  assert.equal((transport as any).waitingGroups.size,0);
});

test('a full room queue degrades to metadata and stop discards pending messages', async t => {
  const { send, seen, transport, signal } = harness(t, () => new Promise(()=>{}));
  await send('blocked','one',true);
  for(let i=1;i<=32;i++) await send(String(i));
  assert.deepEqual(seen,['blocked',...Array.from({length:32},(_,i)=>String(i+1))]);
  await send('aborted','one',true);
  await send('aborted-text');
  signal.abort();
  await transport.stop();
  assert.equal(seen.length,33);
  assert.equal((transport as any).waitingGroups.size,0);
});

test('different senders and expired captions stay separate when a room is released all at once', async t => {
  const first = Promise.withResolvers<InboundMediaAttachment[]>();
  const { send, transport } = harness(t, () => first.promise);
  const batches = burstHub(async i => i.lastHasImage ? 1850 : 650);
  transport.onInbound((e, arrivedAtMs) => {
    void batches.hub.handleInboundEnvelope({
      ...e, senderId:e.messageId==='peer'?'b':'a',
    },{ arrivedAtMs });
  });
  await send('image','one',true);
  t.mock.timers.tick(2100);
  await send('late');
  await send('peer');
  await send('back');
  first.resolve([{kind:'image',localPath:'first.png'}]);
  await drain();
  t.mock.timers.tick(3000);
  assert.deepEqual(batches.seen.map(e=>e.messageId),['image','late','peer','back']);
  assert.deepEqual(batches.seen.map(e=>!!e.attachments?.length),[true,false,false,false]);
});

test('a stalled solo download expires and saturation cannot grow the room map indefinitely', async t => {
  const { send, transport, seen } = harness(t, () => new Promise(()=>{}));
  for(let i=0;i<129;i++) await send('file-'+i,'room-'+i,true);
  assert.equal((transport as any).waitingGroups.size,128);
  assert.deepEqual(seen,['file-128']);
  t.mock.timers.tick(15000);
  assert.equal((transport as any).waitingGroups.size,0);
  assert.equal(new Set(seen).size,129);
  assert.equal(seen.length,129);
});

test('unresponsive policy falls back to the local clock without late or duplicate flushes', async t => {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:10000 });
  const policy = Promise.withResolvers<number>();
  const { hub, seen } = burstHub(i => i.directMentioned ? policy.promise : Promise.resolve(650));
  const send = hub.handleInboundEnvelope({ platform:'qq_official', botId:'test', senderId:'author',
    conversationType:'group',chatId:'one',text:'点名测试',directMentioned:true });
  t.mock.timers.tick(150);
  await send;
  t.mock.timers.tick(500);
  assert.equal(seen.length,1);
  policy.resolve(0);
  await drain();
  t.mock.timers.tick(10000);
  assert.equal(seen.length,1);
});

for (const [delay,gap,count] of [[1300,950,1],[350,500,2]]) {
  test('buffered releases respect a '+delay+'ms policy for messages '+gap+'ms apart', async t => {
    const photo = Promise.withResolvers<InboundMediaAttachment[]>();
    const { send, transport } = harness(t, () => photo.promise);
    const buffered = burstHub(async () => delay);
    const live = burstHub(async () => delay);
    transport.onInbound((e, arrivedAtMs) => {
      if (e.chatId==='live') void live.hub.handleInboundEnvelope(e,{arrivedAtMs});
      if (e.chatId==='buffered' && e.messageId!=='photo') void buffered.hub.handleInboundEnvelope(e,{arrivedAtMs});
    });
    await send('photo','buffered',true);
    await send('first','buffered');
    await send('first','live');
    await drain();
    t.mock.timers.tick(gap);
    await send('second','buffered');
    await send('second','live');
    await drain();
    t.mock.timers.tick(3000);
    photo.resolve([{kind:'image',localPath:'cached.png'}]);
    await drain();
    t.mock.timers.tick(2000);
    const snapshot = (e:CompanionInboundEnvelope) => [e.messageId,e.text];
    assert.equal(live.seen.length,count);
    assert.deepEqual(buffered.seen.map(snapshot),live.seen.map(snapshot));
  });
}

test('a following text does not cancel an image that finishes at four seconds', async t => {
  const slow = Promise.withResolvers<InboundMediaAttachment[]>();
  const { send, transport, seen } = harness(t, () => slow.promise);
  const hydrated: CompanionInboundEnvelope[]=[];
  transport.onInbound(e => hydrated.push(e));
  await send('photo','one',true);
  t.mock.timers.tick(500);
  await send('unrelated');
  t.mock.timers.tick(3500);
  assert.deepEqual(seen,[]);
  slow.resolve([{kind:'image',localPath:'success.png'}]);
  await drain();
  assert.deepEqual(seen,['photo','unrelated']);
  assert.equal(hydrated[0].attachments?.[0].localPath,'success.png');
});

test('a timed-out attachment cannot discard another or mutate the emitted envelope later', async t => {
  const stalled = Promise.withResolvers<InboundMediaAttachment[]>();
  const { transport, signal } = harness(t, async ([item]) => item.url?.endsWith('slow')
    ? stalled.promise : [{...item,localPath:'ok.png'}]);
  const hydrated: CompanionInboundEnvelope[]=[];
  transport.onInbound(e => hydrated.push(e));
  await (transport as any).handleRawInbound({ kind:'group', groupOpenid:'room', author:{id:'a'}, id:'pair',
    attachments:['slow','fast'].map(id=>({content_type:'image/png',url:'https://gchat.qpic.cn/'+id})),
  }, signal.signal);
  await drain();
  t.mock.timers.tick(15000);
  assert.equal(hydrated.length,1);
  assert.deepEqual(hydrated[0].attachments?.map(x=>x.localPath),[undefined,'ok.png']);
  stalled.resolve([{kind:'image',localPath:'late.png'}]);
  await drain();
  assert.equal(hydrated.length,1);
  assert.deepEqual(hydrated[0].attachments?.map(x=>x.localPath),[undefined,'ok.png']);
});

test('timed out rooms release independently while stuck fetches retain their permits until settled', async t => {
  const jobs: PromiseWithResolvers<InboundMediaAttachment[]>[]=[];
  const { send, seen } = harness(t, () => {
    const task = Promise.withResolvers<InboundMediaAttachment[]>();
    jobs.push(task);
    return task.promise;
  });
  for(let n=0;n<16;n++) await send(String(n),'room'+n,true);
  assert.equal(jobs.length,8);
  jobs[0].resolve([{kind:'image'}]);
  await drain();
  assert.equal(jobs.length,9);
  t.mock.timers.tick(15000);
  assert.equal(seen.length,16);
  await send('next','room',true);
  assert.equal(jobs.length,9);
  jobs[1].resolve([{kind:'image'}]);
  await drain();
  assert.equal(jobs.length,10);
  jobs[9].resolve([{kind:'image'}]);
  await drain();
  assert.equal(seen.at(-1),'next');
});

test('the bridge cannot extend an unbounded burst, and ordinary custom timings are preserved', async t => {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:10000 });
  const {hub,seen} = burstHub(async i => i.parts[0]==='custom' ? 6000 : 1e9);
  const send = (text:string) => hub.handleInboundEnvelope({ platform:'qq_official', botId:'test',
    senderId:'a', conversationType:'group', chatId:'one', text, directMentioned:false });
  await send('custom');
  t.mock.timers.tick(5999);
  assert.equal(seen.length,0);
  t.mock.timers.tick(1);
  assert.equal(seen.length,1);
  await send('start');
  t.mock.timers.tick(29000);
  await send('finish');
  t.mock.timers.tick(1000);
  assert.equal(seen.length,2);
  for(let n=0;n<64;n++) await send('abc');
  assert.equal(seen.length,3);
  assert.equal(seen[2].text.split('\n').length,64);
  await send('x'.repeat(65536));
  assert.equal(seen.length,4);
});
