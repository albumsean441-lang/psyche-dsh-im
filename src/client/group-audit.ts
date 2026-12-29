import * as React from 'react';
import type { ClientSessionDetail } from './store.ts';

const h=React.createElement;
const status={
  delivered:'完整送达',interrupted:'投递中断',failed:'投递失败',withheld:'措辞拦截',silent:'静默',
  dry_run:'试运行',local:'仅本地',admitted:'未见草稿',drafted:'未见回执',unknown:'无法确认',
};
const purpose:Record<string,string>={
  choice:'征求选择建议',company:'希望有人陪伴',celebrate:'庆祝',share:'日常分享',topic:'共同话题',
  requested_image:'对方补图',shared_image:'分享图片',repair:'纠正自己的回复',term:'请教群内用语',
  open_group_hook:'向全群提问',implicit_question_or_problem:'隐含问题或求助',related_group_followup:'话题延续',
  confirmed_conversation_followup:'已送达后的追问',substantive_group_context:'有上下文的讨论',
  engaging_topic:'开放讨论',open_question_or_help:'提问或求助',threshold:'达到参与阈值',
};
const actions:Record<string,string>={inform:'补充信息',perspective:'提供观点',ask:'追问细节',acknowledge:'简短回应',
  support:'陪伴倾听',repair:'自我纠正',observe:'旁听'};
const labels:Record<string,string>={invitation:'基础分',relevance:'相关性',value:'贡献',fit:'语气适配',interruption:'打断风险',judgement:'评价风险'};
const feedback:Record<string,string>={confirmed:'引用确认',corrected:'引用纠正',positive:'肯定表达',negative:'反对表达'};
const num=(v?:number|null)=>typeof v==='number' && Number.isFinite(v)?String(Number(v.toFixed(3))):'—';
type Item={
  at:string;score:number|null;threshold:number|null;status:keyof typeof status;trimmed:boolean;
  planId?:string;sent?:number;total?:number;here:boolean;backend:string;fallback:boolean;purpose:string;
  strategy?:string;action?:string;metrics?:Record<string,number>;samples?:number;learned?:number;
  corroborated?:number;reserve?:boolean;feedback?:string;code?:string;
};
type Audit={total:number;counts:Record<keyof typeof status,number>;trimmed:number;items:Item[]};

// Never look up another session or infer a send from draft text or timing.
export function deliveredPreview(detail:ClientSessionDetail,item:Item) {
  const binding=detail.binding;
  if(!binding || binding.sessionId!==detail.sessionId || binding.conversationType!=='group' ||
      !item.here || item.status!=='delivered' || !item.planId) return;
  const matches=detail.timeline.filter(e=>e.sessionId===detail.sessionId && e.bindingKey===binding.bindingKey &&
    e.conversationType==='group' && e.direction==='outbound' && e.planId===item.planId);
  if(matches.length!==1) return;
  const row=matches[0];
  if(row.status!=='sent'|| !row.deliveredAtIso || !row.bubbles.length || row.bubbles.length!==item.sent ||
      !row.bubbles.every(b=>b.delivered===true)) return;
  return row.bubbles.map(b=>b.kind==='text'?b.text:b.kind==='voice'?'[语音]':b.kind==='sticker'?'[表情]':
    b.kind==='image'?'[图片]':'[文件]').join(' ').trim();
}

export function GroupAudit({audit,detail}:{audit:Audit;detail:ClientSessionDetail}) {
  const {counts:c}=audit;
  const muted=(s:string)=>h('div',{className:'cim-muted-text'},s);
  return h('details',{style:{minWidth:0,overflowWrap:'anywhere'}},
    h('summary',{style:{cursor:'pointer'}},'主动插话放行记录 · '+audit.total+' 次放行，'+c.delivered+' 次完整送达'),
    muted('按当前范围最近 100 次放行统计，排除点名和主动联系。只展示新版开始记录的事件。'),
    h('div',{style:{display:'flex',gap:5,flexWrap:'wrap',marginBlock:8}},
      ...Object.entries(status).filter(([key])=>c[key as keyof typeof status]).map(([key,title])=>
        h('span',{key,className:'cim-tag'},title+' '+c[key as keyof typeof status]))),
    muted('其中 '+audit.trimmed+' 条草稿删去了末尾评价。下方展示最近 '+audit.items.length+' 条。'),
    ...audit.items.map((e,i)=>{
      const preview=deliveredPreview(detail,e);
      return h('details',{key:e.at+i,style:{marginBlock:8,borderTop:'1px solid #8884',paddingTop:6}},
        h('summary',{style:{cursor:'pointer'}},new Date(e.at).toLocaleString()+' · '+(purpose[e.purpose]??'达到参与阈值')+
          ' · '+status[e.status]+(e.trimmed?' · 已裁剪':'')),
        h('div',null,'参与分 '+num(e.score)+' / 当时阈值 '+num(e.threshold)+' · '+e.backend+(e.fallback?'（回退）':'')),
        e.strategy && h('div',null,'建议'+actions[e.strategy]+' · '+(e.action?'提示已注入 · '+actions[e.action]:'未确认注入动作提示')),
        e.metrics && muted(Object.entries(labels).map(([k,v])=>v+' '+num(e.metrics?.[k])).join('　')),
        e.corroborated!=null && muted('采纳相互印证的规则分 '+num(e.corroborated)),
        !!e.samples && muted('该动作有效反馈 '+e.samples+' 条，本次修正 '+num(e.learned)),
        e.reserve && muted('晚间预留处于观察模式，启用后该条会被预留规则拦截。'),
        e.sent!=null && muted('投递 '+e.sent+' / '+e.total+' 段'+(e.status==='failed'?' · '+e.code:'')),
        e.feedback && muted('后续反馈 · '+feedback[e.feedback]),
        preview ? h('blockquote',{style:{margin:'6px 0',paddingLeft:9,borderLeft:'2px solid currentColor',whiteSpace:'pre-wrap'}},preview)
          : e.status==='delivered' && muted(e.here?'当前时间线没有可唯一核对的原文。':'其他会话只显示统计和决策。'));
    }));
}
