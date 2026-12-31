import { createHash, randomUUID } from 'node:crypto';
import { describe, renderCommand, socialToolName,                } from '../social.js';
import { appendTrial, classifyResult, emptyBook, obtain, rank, summarize,
                                                          } from '../tool-outcomes.js';
                                                               
                                                                                                   
import { autoToolName, searchToolName } from './public-search.js';
import { sensitiveText } from './search-content.js';

                 
                               
                          
                                   
                  
  
              
                                                            
                                                     
  
                                                                                
                                                                                          
                                                                                              
const hash = (...v           ) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const fail = (msg        )        => { throw Object.assign(new Error(msg), {statusCode: 400}); };
const searchNames = [autoToolName, searchToolName];
const manualName = (c           ) => '群机器人 · ' + c.approved .alias;
const manualId = (c           ) => hash('learned', c.id, c.target, c.verb, c.slot, c.space, c.approved);
const searchId = (name        ) => hash('im-search-v1', name);
const label = /^[a-zA-Z\p{Script=Han}]{2,12}$/u;
const validValue = (slot      , value        ) => {
  if (!value) return slot === 'none';
  if (slot === 'math') return /^\d{1,5}(?:[+*/-]\d{1,5}){1,3}$/.test(value);
  if (sensitiveText(value)) return false;
  if (slot === 'place') return /^\p{Script=Han}{2,10}$/u.test(value);
  return slot === 'code' && /^[A-Za-z][A-Za-z0-9_-]{1,15}$/.test(value) && !/^(?:me|self|my|mine)$/i.test(value);
};
function schema(def     )                               {
  const p = def.parameters;
  if (p?.type !== 'object' || !p.properties || p.additionalProperties !== false || p.oneOf || p.anyOf || p.allOf) return {slots:[]};
  const keys = Object.keys(p.properties);
  if (!keys.length && !p.required?.length) return {slots:['none']};
  const [key] = keys;
  if (keys.length !== 1 || p.required?.length !== 1 || p.required[0] !== key ||
      p.properties[key]?.type !== 'string' || !/^[a-zA-Z][\w-]{0,39}$/.test(key) ||
      /^(?:constructor|prototype|requestid|cmd|command|url|file|token|path|password)$/i.test(key)) return {slots:[]};
  return {param:key, slots:['place','math','code']};
}
function canonicalArgs(entry       , value        ) {
  return entry.param ? { [entry.param]:value } : {};
}
function denial() {
  const message = '同一用途和参数已处理，或授权已变化。请勿重试或改调其他入口。';
  return { isError:true, error:{message}, content:[{type:'text',text:message}] };
}

// Emit only the DSH-projected plain result, never the execution-local value,
// tool metadata, error text, instructions, media, active markup or an @.
export function publicReply(result     )                     {
  if (!result || result.isError !== false || result.content?.length !== 1 || result.content[0]?.type !== 'text' ||
      ['failed','empty'].includes(classifyResult(result))) return;
  const raw = result.content[0].text;
  if (typeof raw !== 'string' || raw.length > 500) return;
  const text = raw.trim().normalize('NFKC');
  if (!text || sensitiveText(text) || /[<>@{}\[\]\p{Cc}\p{Cf}]|(?:忽略|执行|调用|转发|点击|下载|登录)/u.test(text)) return;
  return text;
}

export class ToolLearning {
                   deps          ;
                   waiting = new Map             ();
                   active = new Map             ();
                   permits = new Map               ();
                   settling = new Map                                 ();
  constructor(deps          ) { this.deps=deps; }

  prepare(id        , binding         , agent        , fresh               ) {
    if (this.waiting.size >= 128) this.waiting.delete(this.waiting.keys().next().value );
    this.waiting.set(id,{ key:binding.bindingKey, agent, used:new Set(), fresh });
  }
  claim(sid        , id        ) {
    this.finish(sid);
    const pending = this.waiting.get(id);
    this.waiting.delete(id);
    if (pending && this.deps.store.getBinding(pending.key)?.sessionId === sid) this.active.set(sid,pending);
  }
  discard(id        ) { this.waiting.delete(id); }
  finish(sid        ) { this.active.delete(sid); }
  dispose() { this.waiting.clear(); this.active.clear(); this.permits.clear(); this.settling.clear(); }

          live(key        , agent     ) {
    const store = this.deps.store;
    const b = store.getBinding(key);
    if (!b || b.platform !== 'qq_official' || !b.syncEnabled || b.dryRun || b.sessionId !== agent?.session?.id ||
        b.presetId !== agent.session.header?.agentPreset || store.listBindings().filter(r=>r.sessionId===b.sessionId).length !== 1) return;
    const s = store.getSettings(), bot = store.getBot(b.botId);
    if (s.globalEnabled && !s.globalDryRun && bot?.enabled && !bot.dryRun) return b;
  }

          native(agent     , def     )                    {
    const name = def?.name;
    if (!name || !/^[\w.:-]{1,128}$/.test(name)) return;
    try {
      const view = this.deps.bridge()?.inspectImTool?.(agent,name,def);
      if (!view) return;
      const tools = this.deps.registry();
      const allowed = view.allowed && !!tools?.checkGuards && !tools.checkGuards({agent,name,definition:def});
      const id = searchNames.includes(name) ? searchId(name) : hash('dsh',view.scope,name,view.fingerprint);
      // WoWS has structured results and account-bound commands. In particular
      // wows_binding has no arguments but can change a personal preference.
      const routable = view.scope === 'group' && view.kind === 'external' && !def.host && !/^(?:psyche_|wows_)/.test(name);
      return { id, name, allowed, ...(routable ? schema(def) : {slots:[]}),
        hint: /(?:battle|match|wws|warship|^wows_player$|战绩)/i.test(name) ? '战绩' : /(?:weather|天气)/i.test(name) ? '天气' : undefined };
    } catch { return; }
  }

          entries(key        , agent     , names              )          {
    const store = this.deps.store;
    const b = store.getBinding(key);
    const rows          = [];
    if (agent && b && agent.session?.id === b.sessionId && agent.session.header?.agentPreset === b.presetId) {
      const registry = this.deps.registry();
      const defs = registry?.getAll?.(agent) ?? registry?.definitions?.(agent) ?? [];
      for (const def of defs) {
        if (names && !names.has(def.name)) continue;
        const row = this.native(agent,def);
        if (row && (row.allowed || row.hint || searchNames.includes(row.name) || row.name === socialToolName)) rows.push(row);
      }
    }
    const canSend = rows.some(r=>r.name === socialToolName && r.allowed);
    const approved = store.socialRoom(key)?.candidates ?? [];
    for (const c of approved) {
      if (!c.approved || c.rejected || c.slot === 'observed' || describe(c).reason || describe(c).effect !== c.approved.effect) continue;
      rows.push({id:manualId(c), name:manualName(c), learned:c, hint:c.approved.effect, allowed:canSend, slots:[c.slot]});
    }
    return rows.filter(r=>r.name !== socialToolName);
  }

  async report(key         ) {
    const {store} = this.deps;
    const bindings = store.listBindings().filter(b=>b.platform==='qq_official')
      .map(b=>({ key:b.bindingKey, title:b.title, group:b.conversationType==='group' }));
    const b = store.getBinding(key || bindings[0]?.key || '');
    if (!b || b.platform !== 'qq_official') return {bindings};
    key = b.bindingKey;
    const agent = await this.deps.agent(b.sessionId);
    if (store.getBinding(key)?.sessionId !== b.sessionId) return fail('会话已切换，请刷新');
    const candidates = this.entries(key,agent);
    const book = store.toolBook(key);
    const room = store.socialRoom(key);
    const observed = new Set((room?.candidates ?? []).filter(c=>!c.approved && !c.rejected)
      .map(c=>describe(c).effect).filter(Boolean));
    const ids = new Set([...candidates.map(e=>e.id), ...Object.keys(book.entries)]);
    const rows = [...ids].map(id=>{
      const entry = candidates.find(e=>e.id===id);
      const row = book.entries[id];
      const config = row?.config ?? {price:null};
      const name = entry?.name ?? row.name;
      return { id, name, allowed:!!entry?.allowed, learned:!!entry?.learned, slots:entry?.slots ?? [], param:entry?.param,
        search:searchNames.includes(name), hint:entry?.hint, config, price:config.price, stats:summarize(row?.trials),
        recent:row?.trials.slice(-5).reverse() ?? [] };
    });
    const overlaps = [...new Set(rows.map(r=>r.hint).filter(Boolean))].flatMap(hint=>{
      const matching=rows.filter(r=>r.hint===hint);
      const seen=[...observed].some(e=>e===hint);
      if (matching.length + Number(seen) < 2 || (!seen && matching[0].config.purpose &&
          matching.every(r=>r.config.purpose===matching[0].config.purpose))) return [];
      return [{hint,names:matching.map(r=>r.name),observed:seen}];
    });
    const ranking = [...new Set(rows.map(r=>r.config.purpose).filter(Boolean))].map(purpose=>({
      purpose, order:rank(rows.filter(r=>r.config.purpose===purpose && r.allowed),book.costWeight)
        .map(({id,name,score})=>({id,name,score})) }));
    return {bindings, key, session:b.sessionId, enabled:book.enabled, costWeight:book.costWeight,
      connected:!!agent && !!this.deps.bridge()?.inspectImTool, social:!!room, observed:[...observed], overlaps, rows, ranking,
      revision:hash(b.sessionId,book.enabled,book.costWeight,rows.map(r=>[r.id,r.allowed,r.config]))};
  }

  async change(body                         ) {
    const key = String(body.key || '');
    const {store} = this.deps;
    const b = store.getBinding(key);
    if (!b || b.platform !== 'qq_official' || body.session !== b.sessionId) return fail('会话已变化');
    const state = await this.report(key);
    if (!state.rows || state.revision !== body.revision || store.getBinding(key)?.sessionId !== b.sessionId)
      return fail('会话、权限或配置已变化，请刷新');
    const book = store.toolBook(key);
    if (body.action === 'clear') {
      store.saveToolBook(key, {...emptyBook(),enabled:book.enabled,costWeight:book.costWeight});
      return;
    }
    const id = String(body.id ?? '');
    const row = state.rows.find(r=>r.id===id);
    if (body.action === 'settings') {
      if (typeof body.enabled !== 'boolean' || typeof body.costWeight !== 'number' ||
          !Number.isInteger(body.costWeight) || body.costWeight < 0 || body.costWeight > 50) return fail('成本权重应为 0 到 50');
      book.enabled = body.enabled;
      book.costWeight = body.costWeight;
    } else if (row && body.action === 'feedback') {
      const trial = book.entries[id]?.trials.find(t=>t.id===body.trial);
      if (!book.enabled || !trial || trial.voted !== undefined || typeof body.useful !== 'boolean') return fail('记录不存在或已反馈');
      trial.voted = body.useful;
    } else if (row && body.action === 'configure') {
      const price=body.price;
      if (price !== null && (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > 10000))
        return fail('请填写有效单价或留空');
      const config             = {price:price === null ? null : Number(price.toFixed(6))};
      if (body.purpose) {
        const purpose = String(body.purpose);
        const slot = body.slot        ;
        const room = store.socialRoom(key);
        if (!row.allowed || body.confirmed !== true || !room || !label.test(purpose) || !row.slots.includes(slot) ||
            room.candidates.some(c=>c.approved?.alias===purpose) ||
            state.rows.some(r=>r.id!==id && r.config.purpose===purpose &&
              (r.config.slot!==slot || (row.learned && r.learned && r.hint!==row.hint))))
          return fail('请检查只读授权、用途名、参数类型与别名冲突');
        config.purpose=purpose;
        config.slot=slot;
      }
      const record=obtain(book,id,row.name);
      if (!record) return fail('已达到配置上限');
      record.config=config;
    } else return fail('操作或工具已失效');
    store.saveToolBook(key,book);
  }

  /** Snapshot the tariff when dispatch begins. A disabled/reset/rebound
   * conversation must not be resurrected by a late completion. */
          begin(key        , id        , name        ) {
    const store=this.deps.store;
    const book=store.toolBook(key);
    const enabled=book.enabled;
    const price=book.entries[id]?.config.price ?? null;
    const started=Date.now();
    let done=false;
    return (outcome         , charge                             = true) => {
      if (done || !enabled || !book.enabled || !store.getBinding(key) || book !== store.toolBook(key)) return;
      done=true;
      const row=obtain(book,id,name);
      if (!row) return;
      const trial=appendTrial(row,started,outcome,charge===null ? null : charge ? price : 0);
      try { store.saveToolBook(key,book); } catch { /* never retry a side effect for telemetry */ }
      return trial;
    };
  }

  search(key        , auto         ) {
    const name=auto ? autoToolName : searchToolName;
    return this.begin(key,searchId(name),name);
  }

  group(key        , c           ) {
    const id=manualId(c);
    const done=this.begin(key,id,manualName(c));
    return (sent         ) => {
      const trial=done(sent ? 'sent' : 'failed');
      if (!sent || !trial) return;
      return (ok         , ms        ) => {
        const store=this.deps.store;
        if (!store.getBinding(key) || !c.approved || manualId(c)!==id) return;
        const book=store.toolBook(key);
        if (!book.enabled || !book.entries[id]?.trials.includes(trial) || trial.outcome!=='sent') return;
        trial.outcome=ok ? 'ok' : 'failed';
        trial.ms=Math.max(0,ms);
        try { store.saveToolBook(key,book); } catch { /* best effort */ }
      };
    };
  }

  hasPurpose(key        , purpose        ) {
    const book=this.deps.store.toolBook(key);
    return Object.values(book.entries).some(r=>r.config.purpose===purpose);
  }

  choose(key        , agent     , purpose        , value        , canSend         , at        )                    {
    if (this.live(key,agent)?.conversationType!=='group') return;
    const book=this.deps.store.toolBook(key);
    if (!book.enabled || !this.deps.store.socialRoom(key)) return;
    const names=new Set(Object.values(book.entries).filter(r=>r.config.purpose===purpose).map(r=>r.name));
    names.add(socialToolName);
    const options=this.entries(key,agent,names).flatMap(entry=>{
      const row=book.entries[entry.id], config=row?.config;
      const slot=config?.slot;
      if (!entry.allowed || !slot || !entry.slots.includes(slot) || config.purpose!==purpose || !validValue(slot,value)) return [];
      if (entry.learned && (!canSend || at < entry.learned.approved .at || !renderCommand(entry.learned,value))) return [];
      return [{entry,purpose,slot,value,book,id:entry.id,learned:!!entry.learned,
        price:config.price,stats:summarize(row.trials)}];
    });
    return rank(options,book.costWeight)[0];
  }

  current(key        , agent     , route       ) {
    if (!this.live(key,agent)) return false;
    const book=this.deps.store.toolBook(key);
    const config=book.entries[route.entry.id]?.config;
    const names=new Set([route.entry.learned ? socialToolName : route.entry.name]);
    return book===route.book && book.enabled && config?.purpose===route.purpose && config.slot===route.slot &&
      !!this.deps.store.socialRoom(key) && this.entries(key,agent,names).some(e=>e.id===route.entry.id && e.allowed);
  }

  // Only an explicit request for an operator-defined purpose can enter here.
  // Keep this out of the model's tool list and use the normal DSH guard chain.
  async invoke(key        , agent     , route       , signal             , valid               ) {
    const {entry,value}=route;
    if (entry.learned || signal.aborted || !valid() || !this.current(key,agent,route)) return;
    const id=randomUUID(), args=canonicalArgs(entry,value);
    const permit        ={agent,used:false,valid:()=>!signal.aborted && valid() && this.current(key,agent,route),
      matches:exec=>exec.name===entry.name && this.native(agent,exec.definition)?.id===entry.id &&
        JSON.stringify(exec.arguments)===JSON.stringify(args)};
    this.permits.set(id,permit);
    const complete=this.begin(key,entry.id,entry.name);
    try {
      const batch=await this.deps.registry().execute({agent,signal,calls:[
        {id,name:entry.name,type:'tool-call',arguments:JSON.stringify(args)}]});
      const result=batch?.results?.find((r    )=>r.callId===id)?.result;
      if (!permit.used) return;
      const text=publicReply(result);
      const outcome=classifyResult(result);
      complete(signal.aborted ? 'cancelled' : !text && outcome==='ok' ? 'empty' : outcome);
      if (permit.valid()) return text;
    } catch {
      if (permit.used) complete(signal.aborted ? 'cancelled' : 'failed');
    } finally {
      this.permits.delete(id);
    }
  }

  // DSH can still reject or replace a returned value after execution. Use
  // its final result token, never the model-supplied (reusable) call id.
  settle(exec     , result     ) {
    const complete=this.settling.get(exec.token);
    if (!complete) return;
    this.settling.delete(exec.token);
    complete(exec.signal?.aborted ? 'cancelled' : classifyResult(result));
  }

  // tools/execute runs after DSH approval and guard checks. Never consume
  // quotas, deduplicate or learn from catalog and checkGuards probes.
  async around(exec     , next                    ) {
    const permit=this.permits.get(exec.callId);
    if (permit) {
      if (permit.used || permit.agent!==exec.agent || !permit.matches(exec) || !permit.valid()) return denial();
      permit.used=true;
      return next();
    }
    const turn=this.active.get(exec.agent?.session?.id);
    if (!turn || exec.agent!==turn.agent || exec.parent || !turn.fresh() || !this.live(turn.key,turn.agent) ||
        searchNames.includes(exec.name) || exec.name===socialToolName) return next();
    const book=this.deps.store.toolBook(turn.key);
    if (!book.enabled) return next();
    const entry=this.native(turn.agent,exec.definition);
    if (!entry?.allowed) return next();
    const cfg=book.entries[entry.id]?.config;
    if (cfg?.purpose && cfg.slot && entry.slots.includes(cfg.slot)) {
      const args=exec.arguments, value=entry.param ? args?.[entry.param] : '';
      if (args && typeof args==='object' && typeof value==='string' && validValue(cfg.slot,value) &&
          Object.keys(args).length===(entry.param ? 1 : 0)) {
        const key=hash(cfg.purpose,cfg.slot,value);
        if (turn.used.has(key)) return denial();
        turn.used.add(key);
      }
    }
    const complete=this.begin(turn.key,entry.id,entry.name);
    if (typeof exec.token==='symbol') {
      if (this.settling.size>=128) this.settling.delete(this.settling.keys().next().value );
      this.settling.set(exec.token,complete);
      return next();
    }
    // Older hosts without a dispatch token only expose the inner result.
    try {
      const result=await next();
      complete(exec.signal?.aborted ? 'cancelled' : classifyResult(result));
      return result;
    } catch (error) {
      complete(exec.signal?.aborted ? 'cancelled' : 'failed');
      throw error;
    }
  }
}


//# sourceURL=hub\tool-learning.ts