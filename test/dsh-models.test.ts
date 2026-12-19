import assert from 'node:assert/strict';
import test from 'node:test';
import { DshMediaModels, validateRoutes } from '../src/hub/dsh-models.ts';
import { MediaModels } from '../src/hub/media-models.ts';
import { defaultMediaConfig, parseMediaConfig, publicMediaConfig } from '../src/multimodal.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAGUlEQVR4nO3BMQEAAADCoPVP7WENoAAAAG4MIAABt9NlCQAAAABJRU5ErkJggg==', 'base64');
const visionRoute = { provider: 'pictures', model: 'a/b:1' };
const translationRoute = { provider: 'words', model: 'a/b:1' };
const signal = new AbortController().signal;
const config = { ...defaultMediaConfig(), visionRoute, translationRoute, tagUploads: true };
function fixture() {
  const calls: any[] = [], attachments: any[] = [], custom: any[] = [];
  const state = { images: true, listed: true, prepared: true, finish: 'stop', result: '', mixed: false };
  const llm = {
    listProviders() { return ['pictures', 'words', 'broken', 'unknown'].map(id => ({ id, name: id, key: 'sensitive' })); },
    async listModels(provider: string) {
      if (provider === 'broken') throw new Error('sensitive');
      if (!state.listed) return [];
      return [{ id: 'a/b:1', provider, name: 'Model', secret: 'sensitive',
        inputModalities: provider === 'words' ? ['text'] : undefined }];
    },
    async resolveModelInfo(p: string) {
      return { inputModalities: p === 'pictures' ? (state.images ? ['text', 'image'] : ['text']) : undefined };
    },
    async prepareCall(c: any) {
      return { config: state.mixed ? { ...c, provider: 'words' } : c,
        inputModalities: state.prepared ? ['text', 'image'] : ['text'],
        async *stream(options: any) {
          calls.push(options);
          const text = state.result || (c.provider === 'pictures' ?
            '{"tags":["惊讶"],"isSticker":true,"shareable":true,"confidence":0.96}' : 'hello');
          yield { type: 'reasoning-delta', index: 0, text: 'hidden' };
          yield { type: 'text-delta', index: 1, text: text.slice(0, 3) };
          yield { type: 'text-delta', index: 1, text: text.slice(3) };
          yield { type: 'block-end', index: 1, block: { type: 'text', text } };
          yield { type: 'finish', reason: { kind: state.finish } };
        } };
    },
  };
  const dsh = new DshMediaModels(key => key === 'llm' ? llm : { async admitPromptContent(items: any[]) {
    attachments.push(...items);
    return [{ type: 'image', attachment: { attachmentId: 'test' } }];
  } });
  const models = new MediaModels(async (_url, init) => {
    custom.push(JSON.parse(String(init?.body)));
    return Response.json({ choices: [{ message: { content: 'custom response' } }] });
  }, dsh);
  return { state, calls, attachments, custom, models, llm, dsh };
}

test('separate DSH providers, modality resolution, scrubbed catalog and durable image references', async () => {
  const f = fixture();
  const catalog = await f.dsh.catalog();
  assert.equal(catalog.unavailable, 1);
  assert.deepEqual(catalog.models.filter(m => m.image).map(m => m.provider), ['pictures']);
  assert.equal(catalog.models[2].declared, false);
  assert.doesNotMatch(JSON.stringify(catalog), /sensitive/);
  validateRoutes(config, catalog);
  assert.throws(() => validateRoutes({ ...config, visionRoute: translationRoute }, catalog));
  assert.throws(() => validateRoutes(config, { ...catalog, attachments: false }));
  assert.throws(() => parseMediaConfig(config, { visionRoute: { ...visionRoute, key: 'invalid' } }, []));
  assert.deepEqual((await f.models.inspect(config, png, signal)).tags, ['惊讶']);
  assert.equal(await f.models.translate(config, '早', 'en', signal), 'hello');
  assert.deepEqual(f.calls.map(c => c.provider), ['pictures', 'words']);
  assert.deepEqual(f.calls[0].messages[0].content[1], { type: 'image', attachment: { attachmentId: 'test' } });
  assert.deepEqual(f.calls[1].messages[0].content, [{ type: 'text', text: '早' }]);
  assert.equal(f.attachments.length, 1);
  assert.equal(f.attachments[0].data, png.toString('base64'));
  assert.equal(f.custom.length, 0);
});

test('removed models, changed capabilities, cancellation and mismatched prepared routes never leak to HTTP', async () => {
  const f = fixture();
  const cfg = { ...config, chatUrl: 'https://example.invalid/chat', visionModel: 'old', chatKey: 'sensitive' };
  for (const key of ['images', 'listed', 'prepared', 'mixed'] as const) {
    f.state[key] = !f.state[key];
    await assert.rejects(f.models.inspect(cfg, png, signal), /DSH/);
    f.state[key] = !f.state[key];
  }
  await assert.rejects(f.models.inspect(cfg, png, AbortSignal.abort()));
  assert.equal(f.attachments.length + f.custom.length + f.calls.length, 0);
  f.state.finish = 'error';
  await assert.rejects(f.models.translate(cfg, '你好', 'en', signal), /DSH/);
  assert.equal(f.custom.length, 0);
  f.llm.listModels = () => new Promise(() => {});
  const ctrl = new AbortController();
  const pending = f.models.inspect(cfg, png, ctrl.signal);
  ctrl.abort();
  await assert.rejects(pending);
});

test('legacy and mixed model settings retain secrets, translation never inherits a dormant custom vision route', async () => {
  const f = fixture();
  const base = { ...defaultMediaConfig(), chatUrl: 'https://test.invalid/chat', chatKey: 'sensitive', visionModel: 'fallback' };
  const mixed = parseMediaConfig(base, { visionRoute, translationModel: 'separate', tagUploads: true }, []);
  assert.doesNotMatch(JSON.stringify(publicMediaConfig(mixed)), /sensitive/);
  assert.equal(await f.models.translate(mixed, 'hi', 'ja', signal), 'custom response');
  assert.equal(f.custom[0].model, 'separate');
  assert.equal(await f.models.translate(base, 'hi', 'ja', signal), 'custom response');
  assert.equal(f.custom[1].model, 'fallback');
  await assert.rejects(f.models.translate({ ...base, visionRoute }, 'hi', 'ja', signal));
  assert.equal(f.custom.length, 2);
  assert.equal(parseMediaConfig(mixed, { chatUrl: 'https://test.invalid/new' }, []).chatKey, '');
  const other = parseMediaConfig(base, { translationRoute }, []);
  assert.equal(await f.models.translate(other, 'hi', 'ja', signal), 'hello');
});

test('receipt recognition accepts only high confidence categories, never returns OCR content', async () => {
  const f = fixture();
  for (const [kind, confidence, label] of [['ship_stats', 0.99, '单船数据'], ['error', 1, '失败'],
    ['game', 0.89, null], ['__proto__', 1, null], ['battle_stats', 2, null], ['invented', 1, null]]) {
    f.state.result = JSON.stringify({ kind, confidence, secret: 'injected' });
    assert.equal(await f.models.inspectReceipt(config, png, signal), label);
  }
});
