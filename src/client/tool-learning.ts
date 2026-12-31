import * as React from 'react';
import { apiJson } from './store.ts';
import type { ToolLearning } from '../hub/tool-learning.ts';

type Snapshot = Awaited<ReturnType<ToolLearning['report']>>;
type Row = NonNullable<Snapshot['rows']>[number];
type Change = (body: Record<string, unknown>) => void;
const h=React.createElement;
const outcome = { ok:'有效返回', failed:'失败', empty:'无结果', cancelled:'已取消', sent:'仅送达', unknown:'未核实' };
const slots = { none:'无参数', place:'地名', math:'算式', code:'公开代码' };
const help=(text:string)=>h('div',{className:'cim-mm-help'},text);
const field=(label:string,control:React.ReactNode)=>h('label',{className:'cim-mm-field'},label,control);
const button=(name:string,action:()=>void)=>h('button',{type:'button',className:'cim-btn sm',onClick:action},name);
const percent=(value:number|null)=>value===null?'—':Math.round(value*100)+'%';
const money=(value:number|null)=>value===null?'未知':'¥'+Number(value.toFixed(6));
const metric=(name:string,value:string|number)=>h('div',null,h('span',null,name),h('strong',null,value));

function ToolCard({row:r,change,enabled,social}:{row:Row;change:Change;enabled:boolean;social:boolean}) {
  const [purpose,setPurpose]=React.useState(r.config.purpose??'');
  const s=r.stats;
  const canRoute=r.allowed && social && !!r.slots.length;
  const save=(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    change({action:'configure',id:r.id,price:data.get('price')?Number(data.get('price')):null,
      purpose:canRoute ? purpose.trim() : '',slot:data.get('slot'),confirmed:data.has('confirmed')});
  };
  return h('section',{className:'cim-card cim-mm-card cim-learn-card'},
    h('div',{className:'cim-mm-toolbar'},h('strong',null,r.name),
      h('small',null,r.allowed ? (r.learned?'已审核':r.search?'搜索':'DSH') : '当前不可用')),
    r.config.purpose && h('span',{className:'cim-learn-tag'},r.config.purpose+' · '+slots[r.config.slot!]),
    h('div',{className:'cim-learn-metrics'},
      metric('成功率',percent(s.success)),metric('有效 / 已判定',s.ok+' / '+s.resolved),
      metric('有用 / 评价',s.useful+' / '+s.votes),metric('累计估费',s.count?money(s.cost):'—')),
    help('共 '+s.count+' 次 · 失败 '+s.failed+' · 空结果 '+s.empty+' · 仅送达 '+s.sent+' · 未核实 '+s.unknown+' · 取消 '+s.cancelled),
    help('效果估计 '+(s.evidence?percent(s.quality):'待学习')+' · 单价 '+money(r.config.price)+
      (s.costPerSuccess!=null?' · 每次成功 '+money(s.costPerSuccess):' · 未估费 '+s.unpriced+' 次')+
      (s.averageMs!==null?' · 平均 '+s.averageMs+' ms':'')),
    s.count>0 && h('details',null,h('summary',null,'最近调用与效果反馈'),
      r.recent.map(t=>h('div',{className:'cim-learn-vote',key:t.id},
        h('span',null,new Date(t.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})+
          ' · '+outcome[t.outcome]+' · '+money(t.cost)),
        t.voted!==undefined ? h('strong',null,t.voted?'有用':'无用') : enabled && h('div',{className:'cim-mm-actions'},
          ...[true,false].map(useful=>h('button',{type:'button',key:String(useful),className:'cim-btn sm',
            onClick:()=>change({action:'feedback',id:r.id,trial:t.id,useful})},useful?'有用':'无用')))))),
    (r.allowed || r.config.purpose || r.config.price!==null) && h('details',null,
      h('summary',null,canRoute?'设置单价与等价用途':'设置单价'),
      h('form',{onSubmit:save},
        field(r.search?'每次返回非空来源的价格（元）':'每次尝试的估算单价（元）',
          h('input',{name:'price',className:'cim-input',type:'number',min:0,max:10000,step:0.000001,
            defaultValue:r.config.price??'',placeholder:'留空为未知，免费填 0'})),
        canRoute && field('同用途名称（留空退出自动选择）',h('input',{className:'cim-input',maxLength:12,value:purpose,
          placeholder:'例 查天气',onChange:(e:React.ChangeEvent<HTMLInputElement>)=>setPurpose(e.target.value)})),
        canRoute && !!purpose && field('参数'+(r.param?' · '+r.param:''),h('select',{name:'slot',className:'cim-select',
          defaultValue:r.config.slot??r.slots[0]},r.slots.map(s=>h('option',{key:s,value:s},slots[s])))),
        canRoute && !!purpose && h('label',{className:'cim-mm-toggle'},
          h('input',{type:'checkbox',name:'confirmed',required:true}),
          '已核实只读、对象与范围一致，允许在本群公开查询和回复'),
        !canRoute && r.config.purpose && help('此入口已失效，保存将解除用途关联。'),
        h('button',{className:'cim-btn primary',type:'submit'},'保存此入口'))));
}

export function LearningPanel() {
  const [state,setState]=React.useState<Snapshot>();
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState('');
  const [filter,setFilter]=React.useState('');
  async function sync(key='',patch?:Record<string,unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      const data=await apiJson<Snapshot & {ok:boolean;error?:string}>('/tool-learning?key='+encodeURIComponent(key),patch ? {
        method:'PATCH',body:JSON.stringify({key,session:state?.session,revision:state?.revision,...patch})}:{});
      if (!data.ok) throw new Error(data.error || '保存失败，请刷新后重试');
      setState(data);
      setNotice(patch?'已保存到当前会话。':'');
    } catch(e) {setNotice((e as Error).message || '暂时无法读取工具数据');}
    finally {setBusy(false);}
  }
  React.useEffect(()=>{void sync();},[]);
  const change:Change=body=>void sync(state?.key,body);
  const rows=state?.rows??[];
  const b=state?.bindings.find(r=>r.key===state.key);
  const show=rows.filter(r=>(r.name+' '+(r.hint??'')+' '+(r.config.purpose??'')).toLowerCase().includes(filter.toLowerCase()))
    .sort((a,b)=>Number(!!b.config.purpose)-Number(!!a.config.purpose) || b.stats.count-a.stats.count || Number(b.allowed)-Number(a.allowed));
  return h('div',{className:'cim-mm cim-search cim-learning'},
    h('div',{className:'cim-mm-toolbar'},h('strong',null,'工具效果与成本'),h('div',{className:'cim-mm-actions'},
      b && h('select',{className:'cim-select','aria-label':'统计会话',value:state!.key,disabled:busy,
        onChange:(e:React.ChangeEvent<HTMLSelectElement>)=>{setFilter('');void sync(e.target.value);}},
        state!.bindings.map(row=>h('option',{key:row.key,value:row.key},(row.group?'群聊 · ':'私聊 · ')+(row.title||row.key)))),
      button('刷新',()=>void sync(state?.key)))),
    notice && h('div',{className:'cim-mm-notice',role:'status'},notice),
    !state?.rows ? help(!state?'正在读取…':'请先绑定 QQ 会话。') :
    h('fieldset',{className:'cim-mm',disabled:busy},
      h('div',{className:'cim-search-meter'},
        h('div',{className:'cim-mm-toolbar'},
          h('strong',null,state.enabled?'效果学习中':'已暂停记录与择优'),
          h('div',{className:'cim-mm-actions'},
            button(state.enabled?'暂停':'恢复',()=>change({action:'settings',enabled:!state.enabled,costWeight:state.costWeight})),
            button('清空本会话',()=>{if(window.confirm('删除本会话的统计、费率与用途关联？原有工具权限不变。'))change({action:'clear'});}))),
        help('每个入口保留最近 40 次。成功率只含有明确结果的调用。每次评价替代该次自动判断，影响后续排序。估费不含模型用量和未知费用。'),
        b?.group && h('div',{className:'cim-mm-actions'},'成本权重',
          h('select',{className:'cim-select',value:state.costWeight,'aria-label':'成本权重',
            onChange:(e:React.ChangeEvent<HTMLSelectElement>)=>change({action:'settings',enabled:state.enabled,costWeight:Number(e.target.value)})},
            [0,10,20,30,40,50].map(w=>h('option',{key:w,value:w},w===0?'只看效果':w+' 分'))),
          help('单价 0.01 元扣一半，未知价格按最高扣分。'))),
      !state.connected && help('会话或 Core 未连接，暂时无法核验工具。'),
      b?.group && help(state.social?'给等价入口设置相同的用途名和参数。群友 @普赛珂 调用 用途名 参数 时只选一个。指定机器人别名则不替换。':
        '要比较群机器人与插件，请先在社会学习中开启本群观察并审核指令。'),
      !!state.observed?.length && h('div',{className:'cim-mm-notice'},'已观察到 '+state.observed.join('、')+' 的未审核示范，不计入调用和排名。'),
      state.overlaps?.map(o=>h('div',{className:'cim-mm-notice',key:o.hint},'可能同用途 · '+o.hint,
        help(o.names.join('、')+(o.observed?' 与群内示范':'')+'。提示只用于核对，不自动合并权限。'))),
      state.ranking?.map(r=>h('div',{className:'cim-mm-notice',key:r.purpose},h('strong',null,r.purpose+' · '+(state.enabled?'参考顺序':'暂停')),
        r.order.length ? h('div',{className:'cim-learn-order'},r.order.map(o=>h('div',{key:o.id},
          h('span',null,o.name),h('progress',{max:100,value:Math.max(0,o.score),'aria-label':o.name+' 综合评分'}),
          h('span',null,o.score.toFixed(1)+' 分')))) : help('没有可用入口'))),
      h('input',{type:'search',className:'cim-input',placeholder:'筛选工具名或用途','aria-label':'筛选工具名或用途',value:filter,
        onChange:(e:React.ChangeEvent<HTMLInputElement>)=>setFilter(e.target.value)}),
      !show.length && help('暂无匹配入口。'),
      h('div',{className:'cim-mm-columns'},show.map(row=>h(ToolCard,{key:state.key+row.id+JSON.stringify(row.config),row,
        enabled:state.enabled,social:state.social,change})))));
}
