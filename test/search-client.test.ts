import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import React from 'react';
import { searchDefaults } from '../src/search-config.ts';

test('bundled search tab persists the selected limits and sends no model data or usage records',async()=>{
  const source=readFileSync(resolve(import.meta.dirname,'..','lib/client.js'),'utf8');
  const group={bindingKey:'b:group:g',sessionId:'s',title:'测试群',conversationType:'group',platform:'qq_official',botId:'b'};
  let sent:any;
  const fetch=async(url:string,init:RequestInit)=>{
    assert.equal(url,'/api/companion-im/search');
    if(init.method==='PATCH') sent=JSON.parse(String(init.body));
    return Response.json({ok:true,revision:'r1',config:searchDefaults(),web:true,usage:{day:'sample',used:3},
      rows:[{...group,enabled:true,rule:{},group:true,used:2,autoAllowed:true,manualAllowed:false}]});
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
  click(render(root),'联网搜索');
  const panel=render(root).find(el=>el.type.name==='SearchPanel');
  assert.ok(panel);
  hooks=[];
  const form=()=>render(panel.type,panel.props);
  form();effect!();
  await new Promise(resolve=>setImmediate(resolve));
  const change=(label:string,value:string)=>form().find(el=>el.type==='label'&&el.props.children[0]===label)
    .props.children[1].props.onChange({target:{value}});
  change('全局模式','addressed');
  change('全部会话每日共享额度','75');
  change('会话模式','manual');
  change('每日额度','9');
  change('冷却（秒）','0');
  change('随回复附上来源','domains');
  change('禁止外发的词语','地址\n别名');
  form().find(el=>el.type==='form').props.onSubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.revision,'r1');
  assert.equal(sent.config.mode,'addressed');
  assert.equal(sent.config.dailyLimit,75);
  assert.equal(sent.config.sources,'domains');
  assert.deepEqual(sent.config.blockedWords,['地址','别名']);
  assert.deepEqual(sent.bindings,[{bindingKey:'b:group:g',sessionId:'s',enabled:true,
    rule:{mode:'manual',dailyLimit:9,cooldownSeconds:0}}]);
  assert.doesNotMatch(JSON.stringify(sent),/usage|autoAllowed|测试群/);
});
