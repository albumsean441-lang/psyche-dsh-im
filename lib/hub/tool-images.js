import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
                                                                              
                                                                            
import { QQ_OFFICIAL_CAPABILITIES } from '../types.js';
                                                               
                                                              
import { completeJpeg, sniffMimeType,                             } from '../transports/media-pipeline.js';
                                                    

                                   
                                                                             
                                                                               
 
                                                 
                 
                               
                                
                       
                                             
                          
                                       
  
               
                                                                                              
                                                                                                           
                                                                          
  
const ttl = 120_000;
const skip         = {status:'skipped'};

/** Only an admitted transport callback may prepare an input. Neither a prompt
 * header nor a session replay can reconstruct the live capability. */
export class ToolImages {
                   deps          ;
                   waiting = new Map               ();
                   active = new Map               ();
                   spent = new Map               ();
                   scope = new AsyncLocalStorage                                                                 ();
  constructor(deps          ) { this.deps=deps; }

  prepare(inputId       , binding        , agent       , e        , single        ,
      fresh            , sent         ) {
    const transport=this.deps.live(binding.botId), bridge=this.deps.bridge();
    const bot=this.deps.store.getBot(binding.botId);
    if (!bridge || !transport || !bot || !e.messageId || !e.senderId || e.platform!=='qq_official' ||
        e.isThirdPartyBot || e.qqEvent?.authorBot || e.mentionsOtherOnly || e.senderId===binding.botId ||
        e.botId!==binding.botId || e.chatId!==binding.chatId || e.conversationType!==binding.conversationType ||
        binding.lastPassiveMsgId!==e.messageId || !binding.lastPassiveMsgAt) return;
    // A reconnect can deliver an old event with a new local arrival time.
    const sourceTime=e.qqEvent?.time ?? Date.parse(e.receivedAtIso ?? '');
    const expires=Math.min(binding.lastPassiveMsgAt,sourceTime)+ttl;
    if (!Number.isFinite(expires) || expires<=Date.now()) return;
    if (this.waiting.size>=128) this.discard(this.waiting.keys().next().value );
    const ticket       ={inputId,agent,messageId:e.messageId,binding,transport,bridge,appId:bot.appId,
      at:binding.lastPassiveMsgAt,expires,senderId:e.senderId,name:e.senderNameSource==='fallback'?'':e.senderName??'',
      text:e.text.slice(0,500),single:single && e.text.length<=500 && !e.attachments?.length && !e.replyImages?.length &&
        !e.replyToMessageId && !e.replyToText && !e.addressedMember && !e.qqEvent?.otherMember &&
        !e.qqEvent?.conflictingMention && !e.qqEvent?.peers?.length, fresh,sent,abort:new AbortController()};
    this.waiting.set(inputId,ticket);
  }

  claim(sid       ,id       ) {
    this.finish(sid);
    const t=this.waiting.get(id);
    if (!t || t.binding.sessionId!==sid) return;
    this.waiting.delete(id);
    this.active.set(sid,t);
  }
  discard(id       ) {
    this.waiting.delete(id);
    for (const [sid,t] of this.active) if (t.inputId===id) this.finish(sid);
  }
  finish(sid       ) {
    this.active.get(sid)?.abort.abort();
    this.active.delete(sid);
  }
  dispose() {
    for (const sid of this.active.keys()) this.finish(sid);
    this.waiting.clear();
    this.spent.clear();
    this.scope.disable();
  }

  // Capture the actual DSH dispatch after its permission checks. No model
  // argument can mint a recipient or turn a web request into a QQ request.
  async around(exec    ,next                 ) {
    const ticket=this.active.get(exec.agent?.session?.id);
    if (!ticket || ticket.agent!==exec.agent || exec.parent ||
        (exec.name!=='wows_player' && exec.name!=='wows_binding') || exec.definition?.name!==exec.name) {
      return this.scope.exit(next);
    }
    // Descendant tasks can outlive next(). Close the capability when the
    // dispatch settles, even when the model still has another tool to call.
    const end=new AbortController();
    const signal=exec.signal ? AbortSignal.any([end.signal,exec.signal]) : end.signal;
    try {
      return await this.scope.run({ticket,name:exec.name,image:exec.arguments?.image===true,signal},next);
    } finally { end.abort(); }
  }

          current(t       ) {
    const {store}=this.deps, prior=t.binding, sid=prior.sessionId;
    if (this.active.get(sid)!==t || t.abort.signal.aborted || !t.fresh() || t.bridge!==this.deps.bridge() ||
        t.transport!==this.deps.live(prior.botId) || t.transport.getStatus().state!=='connected' ||
        store.listBindings().filter(row=>row.sessionId===sid).length!==1) return;
    const b=store.getBinding(prior.bindingKey), s=store.getSettings(), bot=store.getBot(prior.botId);
    const turn=this.deps.turn(sid);
    if (!s.globalEnabled || s.globalDryRun || !bot?.enabled || bot.dryRun || bot.appId!==t.appId ||
        !b?.syncEnabled || b.dryRun || b.sessionId!==sid || b.botId!==prior.botId || b.presetId!==prior.presetId ||
        b.chatId!==prior.chatId || b.conversationType!==prior.conversationType || b.platform!=='qq_official' ||
        b.lastPassiveMsgId!==t.messageId || b.lastPassiveMsgAt!==t.at ||
        Date.now()<t.at || Date.now()>=t.expires ||
        (turn!=null && t.bridge.isTurnSilent?.(sid,turn))) return;
    return b;
  }

  input(sid       ,inputId       ,messageId       ) {
    const ctx=this.scope.getStore(), t=ctx?.ticket;
    if (!t || ctx.signal?.aborted || t.binding.sessionId!==sid || t.inputId!==inputId ||
        t.messageId!==messageId || !this.current(t)) return;
    return {senderId:t.senderId,senderName:t.name,single:t.single,text:t.text};
  }

  async deliver(req                  )                 {
    const ctx=this.scope.getStore(), t=ctx?.ticket;
    if (!t || ctx.name!=='wows_player' || !ctx.image || req?.tool!==ctx.name || req.mimeType!=='image/jpeg' ||
        !Buffer.isBuffer(req.bytes) || req.bytes.length>8*1024*1024 || sniffMimeType(req.bytes)!=='image/jpeg' ||
        !completeJpeg(req.bytes) || req.bytes.at(-2)!==255 || req.bytes.at(-1)!==217 ||
        !(req.signal instanceof AbortSignal) || typeof req.valid!=='function') return skip;
    const {sessionId:sid,inputId,messageId}=req;
    const {store,media,sse}=this.deps;
    const signal=AbortSignal.any([req.signal,t.abort.signal,ctx.signal]);
    const live=()=>{
      if (signal.aborted || !this.input(sid,inputId,messageId)) return;
      try { if (req.valid()!==true || signal.aborted) return; } catch { return; }
      return this.current(t);
    };
    const b=live();
    if (!b) return skip;
    const caps=t.transport.capabilities??QQ_OFFICIAL_CAPABILITIES;
    const group=b.conversationType==='group';
    if (group && (!t.bridge.isTurnSilent || (this.deps.turn(sid) ?? -1)<0)) return skip;
    const max=group?caps.maxPassiveBubblesGroup:caps.maxPassiveBubblesPrivate;
    const window=group?caps.passiveWindowGroupMs:caps.passiveWindowPrivateMs;
    const allowed=(row        )=>caps.supportsImage && Date.now()-t.at<window && row.lastPassiveUsedCount<max;
    const key=JSON.stringify([b.bindingKey,t.appId,messageId]);
    for (const [k,until] of this.spent) if (until<=Date.now()) this.spent.delete(k);
    if (!allowed(b) || this.spent.has(key) || this.spent.size>=2048) return skip;
    this.spent.set(key,t.at+window);
    try {
      const asset=media.saveMediaBuffer(req.bytes,'wows.jpg');
      const now=live();
      if (!now || !allowed(now)) return skip;
      const used=now.lastPassiveUsedCount;
      // Reserve before the first await. An ambiguous SDK failure can already
      // have consumed a passive reply, so it must not authorize a retry.
      const reserved=store.updateBinding(b.bindingKey,{lastPassiveUsedCount:used+1});
      if (!reserved) return skip;
      const result=await t.transport.sendSegment({
        chatId:b.chatId,conversationType:b.conversationType,passiveMsgId:messageId,passiveRepliesUsed:used,
        msgSeqOffset:used,preferMarkdown:false,requirePassiveImage:true,
      },{kind:'image',index:0,delayMs:0,localPath:asset.localPath,mimeType:asset.mimeType,alt:'战舰世界战绩'},signal)
        .catch(()=>undefined);
      const delivered=!!(result?.ok && result.usedPassiveWindow && !result.degradedToText && result.providerMessageId);
      if (delivered) t.sent();
      const stamp=new Date().toISOString();
      const entry                ={
        id:'tl_'+randomUUID(),sessionId:sid,bindingKey:b.bindingKey,direction:'outbound',source:'tool_reply',
        senderId:b.botId,senderName:store.getBot(b.botId)?.name??'普赛珂',conversationType:b.conversationType,
        text:'[战舰世界战绩图]',createdAt:stamp,status:delivered?'sent':'failed',
        deliveredAtIso:delivered?stamp:undefined,errorText:delivered?undefined:'战绩图未获得投递回执',
        bubbles:[{kind:'image',assetUrl:asset.assetUrl,mimeType:asset.mimeType,delivered,
          providerMessageId:delivered?result?.providerMessageId:undefined}],
      };
      const latest=store.getBinding(b.bindingKey);
      if (latest?.sessionId===sid && latest.botId===b.botId && latest.chatId===b.chatId) {
        store.appendTimeline(entry);
        sse.publish('timeline_entry',{entry,binding:latest},sid);
        sse.publish('binding_updated',{binding:latest},sid);
      }
      return {status:delivered?'sent':'failed'};
    } catch { return {status:'failed'}; }
  }
}


//# sourceURL=hub\tool-images.ts