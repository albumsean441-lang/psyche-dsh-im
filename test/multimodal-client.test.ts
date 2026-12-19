import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import React from 'react';
import { defaultMediaConfig, parseMediaConfig, publicMediaConfig } from '../src/multimodal.ts';

// Exercise the shipped client through DSH's loader. No DOM, real account or QQ connection.
test('the bundled workbench saves group opt-ins, switches speech modes and never copies saved keys into the form', async () => {
  const source = readFileSync(resolve(import.meta.dirname, '..', 'lib/client.js'), 'utf8');
  const bindingKey = 'bot:group:room';
  const group = { bindingKey, conversationType: 'group', platform: 'qq_official', title: '测试群', botId: 'bot' };
  let config = { ...defaultMediaConfig(), chatUrl: 'https://test.invalid/chat', chatKey: 'do-not-copy', visionModel: 'test' };
  let sent = '';
  let review: any;
  const fetch = async (url: string, init: RequestInit) => {
    if (url === '/api/companion-im/social') {
      if (init.method === 'PATCH') review = JSON.parse(String(init.body));
      return Response.json({ ok: true, groups: [{ key: bindingKey, enabled: true, markdown: true, title: '测试群',
        candidates: [{ id: 'evidence', effect: '天气', updated: 3, syntax: '/tq 〈地名〉', target: 'peer',
          matches: 3, quotes: 2, speakers: 2, errors: 0, confidence: 77 }] }] });
    }
    assert.equal(url, '/api/companion-im/multimodal');
    if (init.method === 'PATCH') {
      sent = String(init.body);
      config = parseMediaConfig(config, JSON.parse(sent), [bindingKey]);
    }
    return Response.json({ ok: true, config: publicMediaConfig(config), catalog: {
      ready: true, attachments: true, unavailable: 0, models: ['pictures', 'words'].map(provider => ({
        provider, providerName: provider, model: 'same', name: 'same', image: provider === 'pictures', text: true, declared: true,
      })) } });
  };
  let root: any;
  let hooks: any[] = [];
  let index = 0;
  let effect: (() => void) | undefined;
  const react = { ...React, useState(start: any) {
    const slot = index++;
    if (!(slot in hooks)) hooks[slot] = start;
    return [hooks[slot], (v: any) => { hooks[slot] = typeof v === 'function' ? v(hooks[slot]) : v; }];
  }, useEffect(callback: () => void) { effect = callback; }, useSyncExternalStore(_subscribe: unknown, snapshot: () => any) {
    return { ...snapshot(), bindings: [group] };
  } };
  vm.runInNewContext(source, { fetch, console, window: { __ModuleLoader__: {
    load({ factory }: any) { root = factory(() => react).CompanionImWorkbenchPage; },
  } } });
  function elements(tree: any): any[] {
    if (Array.isArray(tree)) return tree.flatMap(elements);
    return tree?.props ? [tree, ...elements(tree.props.children)] : [];
  }
  function render(fn: any, props = {}) { index = 0; return elements(fn(props)); }
  function click(tree: any[], name: string) {
    const button = tree.find(el => el.type === 'button' && el.props.children === name);
    assert.ok(button && !button.props.disabled, name);
    button.props.onClick();
  }
  click(render(root), '多模态');
  const panel = render(root).find(el => el.type.name === 'MultimodalPanel');
  assert.ok(panel);
  hooks = [];
  const form = () => render(panel.type, panel.props);
  form();
  effect!();
  await new Promise(resolve => setImmediate(resolve));
  const selector = (name: string) => form().find(el => el.type === 'label' && el.props.children[0] === name)?.props.children[1];
  const vision = selector('识图来源');
  assert.equal(vision.props.children.length, 2);
  assert.equal(selector('翻译来源').props.children.length, 3);
  vision.props.onChange({ target: { value: '["pictures","same"]' } });
  assert.equal(selector('识图模型'), undefined);
  assert.ok(selector('翻译模型'));
  selector('翻译来源').props.onChange({ target: { value: '["words","same"]' } });
  assert.equal(selector('模型接口'), undefined);
  const checkbox = form().find(el => el.type === 'label' && el.props.children[1] === '测试群 · bot');
  assert.ok(checkbox);
  checkbox.props.children[0].props.onChange({ target: { checked: true } });
  click(form(), '语音与翻译');
  const mode = form().find(el => el.type === 'select' && el.props.value === 'original');
  mode.props.onChange({ target: { value: 'translate' } });
  assert.ok(form().some(el => el.type === 'label' && el.props.children[0] === '目标语种'));
  const provider = form().find(el => el.type === 'select' && el.props.value === 'openai');
  provider.props.onChange({ target: { value: 'gptSovits' } });
  assert.ok(form().some(el => el.type === 'label' && el.props.children[0] === '参考音频路径'));
  assert.ok(!form().some(el => el.type === 'label' && el.props.children[1] === '当前服务和音色支持情绪'));
  click(form(), '保存设置');
  await new Promise(resolve => setImmediate(resolve));
  assert.doesNotMatch(sent, /do-not-copy/);
  assert.equal(config.chatKey, 'do-not-copy');
  assert.deepEqual(config.collectGroups, [bindingKey]);
  assert.equal(config.languageMode, 'translate');
  assert.deepEqual(config.visionRoute, { provider: 'pictures', model: 'same' });
  assert.deepEqual(config.translationRoute, { provider: 'words', model: 'same' });
  assert.equal(config.speechProvider, 'gptSovits');
  assert.equal(config.speechEnabled, false);

  hooks = [];
  click(render(root), '社会学习');
  const social = render(root).find(el => el.type.name === 'SocialPanel');
  assert.ok(social);
  hooks = [];
  const page = () => render(social.type, social.props);
  page();
  effect!();
  await new Promise(resolve => setImmediate(resolve));
  click(page(), '审核指令');
  assert.equal(review, undefined);
  click(page(), '已核实只读，批准');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(review, { key: bindingKey, action: 'approve', id: 'evidence', updated: 3,
    effect: '天气', alias: '天气', readOnly: true });
});
