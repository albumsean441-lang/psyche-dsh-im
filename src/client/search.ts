import * as React from 'react';
import { searchDefaults, searchPolicy, searchRanges, type SearchSettings, type SearchRule, type SearchMode } from '../search-config.ts';
import { apiJson } from './store.ts';

const h = React.createElement;
const modes = { auto:'自主判断', addressed:'仅被直接点名', manual:'仅搜索指令', off:'关闭' };
const help = (text:string) => h('div',{className:'cim-mm-help'},text);
const field = (name:string,control:React.ReactNode) => h('label',{className:'cim-mm-field'},name,control);
const pair = (...children:React.ReactNode[]) => h('div',{className:'cim-mm-pair'},...children);
const card = (name:string,...children:React.ReactNode[]) => h('section',{className:'cim-card cim-mm-card'},h('h3',null,name),...children);
function choose(name:string,value:string,options:Record<string,string>,set:(v:string)=>void) {
  return field(name,h('select',{className:'cim-select',value,onChange:(e:React.ChangeEvent<HTMLSelectElement>)=>set(e.target.value)},
    Object.entries(options).map(([key,text])=>h('option',{value:key,key},text))));
}
function number(name:string,value:number|undefined,range:readonly number[],set:(v:number|undefined)=>void,inherit?:number) {
  return field(name,h('input',{className:'cim-input',type:'number',min:range[0],max:range[1],step:1,required:inherit===undefined,
    value:Number.isFinite(value)?value:'',placeholder:inherit===undefined?'':('继承 '+inherit),
    onChange:(e:React.ChangeEvent<HTMLInputElement>)=>set(e.target.value===''?undefined:Number(e.target.value))}));
}
type Room = { bindingKey:string; sessionId:string; group:boolean; title:string; enabled:boolean; rule:SearchRule;
  used:number; last:number; autoAllowed:boolean|null; manualAllowed:boolean|null };
type Info = {ok:boolean;error?:string;config:SearchSettings;rows:Room[];web:boolean;revision:string;
  usage:{day:string;used:number;auto:number;found:number;empty:number;cancelled:number;failed:number}};

export function SearchPanel({ dryRun }: { dryRun:boolean }) {
  const [state,setState]=React.useState<Info>();
  const [busy,setBusy]=React.useState(false);
  const [dirty,setDirty]=React.useState(false);
  const [notice,setNotice]=React.useState('');
  async function sync(save:boolean) {
    setBusy(true);
    try {
      const body=state && {config:state.config,revision:state.revision,
        bindings:state.rows.map(({bindingKey,sessionId,enabled,rule})=>({bindingKey,sessionId,enabled,rule}))};
      const result=await apiJson<Info>('/search',save?{method:'PATCH',body:JSON.stringify(body)}:{});
      if (!result.ok) return setNotice(result.error||'搜索设置读取失败。');
      setState(result);
      setDirty(false);
      setNotice(save?'已保存，下一条消息起生效。':'');
    } catch { setNotice('无法连接 IM 服务，请重试。'); }
    finally { setBusy(false); }
  }
  React.useEffect(()=>{void sync(false);},[]);
  if (!state) return h('div',{className:'cim-card'}, notice||'正在读取搜索设置…',
    notice && h('button',{className:'cim-btn',onClick:()=>void sync(false)},'重试'));
  const {config:c,rows,usage:u}=state;
  const patch=(changes:Partial<SearchSettings>)=>{setState({...state,config:{...c,...changes}});setDirty(true);};
  const setRoom=(row:Room,values:Partial<Room>)=>{
    setState({...state,rows:rows.map(r=>r===row?{...r,...values}:r)});setDirty(true);
  };
  const n=(key:keyof typeof searchRanges,name:string)=>number(name,c[key],searchRanges[key],v=>patch({[key]:v??NaN}));
  const words=(key:'allowDomains'|'denyDomains'|'blockedWords',name:string)=>
    field(name,h('textarea',{className:'cim-textarea',rows:2,value:c[key].join('\n'),spellCheck:false,
      onChange:(e:React.ChangeEvent<HTMLTextAreaElement>)=>patch({[key]:e.target.value.split('\n')})}));
  const status=(v:boolean|null)=>v===null?'待会话连接核验':v?'已授权':'未授权';
  const save=(e:React.FormEvent)=>{
    e.preventDefault();
    if (!busy && dirty) void sync(true);
  };
  return h('form',{className:'cim-mm cim-search',onSubmit:save},
    h('div',{className:'cim-mm-toolbar'},
      h('div',null,h('strong',null,'联网搜索'),help('由 DSH 选择搜索服务和计费账号，使用前请核对提供方。')),
      h('div',{className:'cim-mm-actions'},
        h('button',{type:'button',className:'cim-btn',disabled:busy,onClick:()=>void sync(false)},dirty?'放弃修改':'刷新用量'),
        h('button',{type:'submit',className:'cim-btn primary',disabled:busy||!dirty},busy?'处理中…':'保存搜索设置'))),
    (c.mode==='manual' && !c.shortcuts) && help('当前仅允许指令且已禁用快捷指令，所有会话都将暂停搜索。'),
    notice && h('div',{className:'cim-mm-notice',role:'status'},notice),
    (!state.web||dryRun) && h('div',{className:'cim-mm-notice'},dryRun?'试运行中，搜索暂停。':'DSH Web 服务未加载，搜索不可用。'),
    h('div',{className:'cim-search-meter'},
      h('div',{className:'cim-mm-toolbar'},h('strong',null,'今日请求 · '+u.day),
        h('span',null,u.used+' / '+(Number.isFinite(c.dailyLimit)?c.dailyLimit:'—')+' 次')),
      h('progress',{value:u.used,max:c.dailyLimit||1,'aria-label':'今日搜索用量'}),
      help('自主 '+u.auto+' · 有结果 '+u.found+' · 无可用来源 '+u.empty+' · 失败 '+u.failed+' · 取消 '+u.cancelled+
        '。按尝试计数，北京时间零点重置。服务商账单可能不同。')),
    h('fieldset',{className:'cim-mm-columns',disabled:busy},
      h('div',{className:'cim-mm'},card('参与条件',
        choose('全局模式',c.mode,modes,v=>patch({mode:v as SearchMode})),
        help('自主判断允许普赛珂在 Core 已决定参与的对话里自行查证，不要求 @。点名模式仅在群里单独 @ 时自主查询，主人私聊不受此限制。'),
        h('label',{className:'cim-mm-toggle'},h('input',{type:'checkbox',checked:c.shortcuts,
          onChange:(e:React.ChangeEvent<HTMLInputElement>)=>patch({shortcuts:e.target.checked})}),'同时保留“搜索 …”和 /search 快捷指令'),
        help('自主查询需在 DSH 陪伴工具权限中允许 psyche_search_auto。快捷指令单独需要 psyche_search_public。新绑定默认关闭。'),
        pair(n('perTurn','每轮最多查询次数'),n('maxAgeSeconds','本轮授权有效期（秒）')),
        pair(n('timeoutSeconds','单次超时（秒）'),n('maxQueryChars','关键词最长字符数'))),
      card('结果展示',choose('随回复附上来源',c.sources,{links:'网页链接',domains:'仅域名',none:'不自动附上'},v=>patch({sources:v as SearchSettings['sources']})),
        pair(n('resultCount','每次最多返回条数'),n('snippetChars','每条摘录字符数')),
        help('只传递当前消息中选出的公开关键词。模型可以参考标题与摘录，查完后仍可保持静默。来源只随最终回复发送。'))),
      h('div',{className:'cim-mm'},card('请求预算',
        n('dailyLimit','全部会话每日共享额度'),
        pair(n('groupLimit','每群每日额度'),n('groupCooldown','群聊冷却（秒）')),
        pair(n('ownerLimit','主人每日额度'),n('ownerCooldown','主人冷却（秒）')),
        help('各会话共享总额。冷却从最近一次查询开始计算，同一轮内的补充查证仍受单轮和每日额度限制。')),
      card('隐私与来源过滤',words('blockedWords','禁止外发的词语'),words('allowDomains','仅保留这些来源（可留空）'),
        words('denyDomains','排除来源'),help('每行一项。域名包含子域，排除优先。来源在搜索返回后筛选，不改变关键词的接收方。基础隐私过滤始终开启。')))),
    h('div',null,h('strong',null,'已绑定会话'),help('会话模式不能扩大全局权限。数字留空继承默认值。普通私聊不开放搜索。')),
    h('fieldset',{className:'cim-mm-columns cim-search-rooms',disabled:busy},rows.map(r=>{
      const policy=searchPolicy(c,{searchEnabled:r.enabled,searchRule:r.rule,conversationType:r.group?'group':'direct'});
      const rule=(changes:SearchRule)=>setRoom(r,{rule:{...r.rule,...changes}});
      return h('div',{className:'cim-card cim-mm-card',key:r.bindingKey},
        h('div',{className:'cim-mm-toolbar'},
          h('label',{className:'cim-mm-toggle'},h('input',{type:'checkbox',checked:r.enabled,
            onChange:(e:React.ChangeEvent<HTMLInputElement>)=>setRoom(r,{enabled:e.target.checked})}),r.title),
          h('span',{className:'cim-tag info'},'已用 '+r.used+' / '+(policy.dailyLimit||'—'))),
        choose('会话模式',r.rule.mode??'',{'':'继承全局',...modes},v=>rule({mode:v?v as SearchMode:undefined})),
        pair(number('每日额度',r.rule.dailyLimit,searchRanges.groupLimit,v=>rule({dailyLimit:v}),r.group?c.groupLimit:c.ownerLimit),
          number('冷却（秒）',r.rule.cooldownSeconds,searchRanges.groupCooldown,v=>rule({cooldownSeconds:v}),r.group?c.groupCooldown:c.ownerCooldown)),
        h('div',{className:'cim-mm-actions cim-mm-help'},h('span',null,'模式 · '+modes[policy.mode]),
          h('span',null,'自主工具 · '+status(r.autoAllowed)),h('span',null,'快捷指令 · '+status(r.manualAllowed))));
    })),
    !rows.length && help('尚未绑定主人私聊或 QQ 群。'),
    h('div',{className:'cim-mm-actions'},
      h('button',{className:'cim-btn',type:'button',disabled:busy,onClick:()=>patch(searchDefaults())},'恢复全局默认值'),
      h('button',{className:'cim-btn primary',type:'submit',disabled:busy||!dirty},'保存搜索设置')));
}
