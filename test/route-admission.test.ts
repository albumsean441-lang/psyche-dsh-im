import assert from 'node:assert/strict';
import test from 'node:test';
import { admitRoute } from '../src/route-admission.ts';

test('same-origin host routes require an admitted peer or explicit legacy admission', () => {
  const request = { headers: {} } as any;
  const run = (connection: any, peer?: unknown) => {
    let status = 0;
    let ended = false;
    const res = { writeHead(s: number) {status=s;}, end() { ended=true; } } as any;
    const allowed = admitRoute(request, res, peer, () => connection);
    assert.equal(ended, !allowed);
    return allowed ? 200 : status;
  };
  assert.equal(run(undefined),503);
  assert.equal(run(undefined, null),503);
  assert.equal(run({admit:()=>undefined}),503);
  assert.equal(run({admit(){throw new Error('offline');}}),503);
  assert.equal(run({admit:()=>({peer:{}})}),200);
  assert.equal(run({admit:()=>({rejection:401}), requestRejection:()=>undefined}),401);
  assert.equal(run({requestRejection:()=>403}),403);
  assert.equal(run({requestRejection:()=>undefined}),200);
  assert.equal(run(undefined, {}),200);
});
