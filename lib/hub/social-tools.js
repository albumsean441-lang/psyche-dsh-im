import { randomUUID } from 'node:crypto';
import { describe, digest, failedReceipt, inferEffect, learn, newRoom, parseExample, refreshEvidence, renderCommand,
  replyWindow, socialToolName, validMember,                                                              } from '../social.js';
import { visionConfigured } from '../multimodal.js';
                                                     
                                                       
import { cachedImage } from './sticker-library.js';
                                                               
                                                                                                
                                                              

                
                                                                                       
                                       
                                      
  
                 
                          
                                                                                               
                               
                                               
                                       
                                             
                                             
  
                                                            
                 
                                        
                                           
  
const ageLimit = 45_000;
const invalid = (message        )        => { throw Object.assign(new Error(message), { statusCode: 400 }); };
function preview(c           ) {
  return { ...describe(c), id: c.id, target: c.target, updated: c.updated,
    alias: c.approved?.alias, rejected: !!c.rejected };
}

/** A DSH tool has no free-form recipient, arguments or permission setter.
 * Only a live QQ callback may mint a single short-lived grant for it. */
export class SocialTools {
                   deps          ;
                   pending = new WeakMap                       ();
                   inspections = new Map                             ();
                   running = new WeakSet            ();
                   receipts = new WeakMap              
                                                                                                 
    ();
                   grants = new Map               ();
          registry           ;
          closed = false;
          unregister             ;

  constructor(deps          ) { this.deps = deps; }

  mount(tools           ) {
    if (!tools?.register || !tools.execute || this.registry || this.closed) return;
    const stop = tools.register({
      name: socialToolName,
      description: 'IM 内部使用。按当前群友的明确请求代发一次已审核的只读查询。仅 IM 能签发一次性请求，请勿自行调用。',
      parameters: { type: 'object', properties: { requestId: { type: 'string' } },
        required: ['requestId'], additionalProperties: false },
      output: { schema: { type: 'object', properties: { sent: { type: 'boolean' } },
        required: ['sent'], additionalProperties: false },
        render: (_args         , value         ) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (args                        , ctx                                                                 ) => {
        const key = args?.requestId ?? '';
        const grant = this.grants.get(key);
        if (!grant || grant.session !== ctx?.agent?.session?.id || this.closed || ctx.signal?.aborted) return { sent: false };
        this.grants.delete(key);
        return { sent: await grant.spend() };
      },
    });
    this.registry = tools;
    if (typeof stop === 'function') this.unregister = stop              ;
  }

  cancelImages(room             ) {
    for (const [current, controller] of this.inspections) {
      if (!room || room === current) {
        controller.abort();
        this.inspections.delete(current);
      }
    }
  }

  dispose() {
    this.closed = true;
    this.cancelImages();
    this.grants.clear();
    this.unregister?.();
    this.registry = undefined;
  }

  list() {
    const store = this.deps.store;
    return store.listBindings().filter(b => b.platform === 'qq_official' && b.conversationType === 'group')
      .map(b => {
        const room = store.socialRoom(b.bindingKey);
        return { key: b.bindingKey, title: b.title, enabled: !!room, markdown: !!store.getBot(b.botId)?.markdownEnabled,
          analyzeImages: room?.analyzeImages === true, vision: visionConfigured(store.getMediaConfig()),
          lastStatus: room?.lastStatus ?? '', candidates: room?.candidates.map(preview) ?? [] };
      });
  }

  review(body                         ) {
    const store = this.deps.store;
    const key = String(body?.key ?? '');
    const row = store.getBinding(key);
    if (!row || row.conversationType !== 'group' || row.platform !== 'qq_official' ||
        key !== row.botId + ':group:' + row.chatId) return invalid('请先绑定 QQ 群');
    const room = store.socialRoom(key);
    if (body.action === 'enable') {
      if (!room) store.saveSocialRoom(key, newRoom(Date.now()));
      return;
    }
    if (body.action === 'disable') {
      if (room) { this.pending.delete(room); this.cancelImages(room); }
      for (const row of Object.values(store.toolBook(key).entries)) {
        delete row.config.purpose;
        delete row.config.slot;
      }
      store.saveSocialRoom(key);
      return;
    }
    if (body.action === 'images') {
      if (!room || typeof body.enabled !== 'boolean') return invalid('请先开启本群观察');
      if (body.enabled && !visionConfigured(store.getMediaConfig())) return invalid('请先在多模态中配置识图模型');
      if (room.analyzeImages !== body.enabled) {
        this.cancelImages(room);
        this.pending.delete(room);
        room.analyzeImages = body.enabled;
        store.saveSocialRoom(key, room);
      }
      return;
    }
    const item = room?.candidates.find(c => c.id === body.id);
    if (!room || !item) return invalid('找不到当前群的候选指令');
    if (body.action === 'approve') {
      const alias = typeof body.alias === 'string' ? body.alias.trim() : '';
      const { reason, effect } = describe(item);
      if (reason || !effect || item.rejected || item.approved || body.readOnly !== true ||
          body.updated !== item.updated || body.effect !== effect || !validMember(item.target)) {
        return invalid('请刷新证据，核实目标机器人与只读用途后再批准');
      }
      if (!/^[a-zA-Z\p{Script=Han}]{2,12}$/u.test(alias) ||
          this.deps.learning?.hasPurpose(key, alias) ||
          room.candidates.some(c => c.approved?.alias === alias)) return invalid('别名应为本群唯一的 2 至 12 个汉字或字母，不能与用途重名');
      item.approved = { alias, effect, at: Date.now() };
    } else if (body.action === 'revoke' || body.action === 'reject' || body.action === 'restore') {
      delete item.approved;
      item.rejected = body.action === 'reject';
      if (item.rejected) this.cancelImages(room);
    } else return invalid('未知审核操作');
    store.saveSocialRoom(key, room);
  }

  // Called only at transport ingress. Return true for bot traffic and reserved
  // requests, so neither can trigger a second model turn or sticker collection.
  accept(e       )          {
    if (this.closed || e.conversationType !== 'group' || e.platform !== 'qq_official') return false;
    const key = e.botId + ':group:' + e.chatId;
    const store = this.deps.store;
    const room = store.socialRoom(key);
    if (!room) return false;
    const fact = e.qqEvent;
    const bot = e.isThirdPartyBot || fact?.authorBot === true;
    const reserved = e.directMentioned && /^(?:请(?:帮我)?)?调用(?:\s|$)/u.test(e.text.trim());
    const consume = !!bot || reserved;
    const now = Date.now();
    if (!fact || !e.messageId || !validMember(e.senderId) || !Number.isFinite(fact.time) ||
        fact.time < room.enabledAt || now - fact.time > ageLimit || fact.time > now + 5_000 ||
        !store.getSettings().globalEnabled || !store.getBot(e.botId)?.enabled) return consume;
    const id = digest(room, 'msg:' + e.messageId);
    if (room.seen.includes(id)) return consume;
    // Delivery alone is not success. Only trust a fresh, exact quote from
    // the targeted bot. Never learn a second demonstration from our own call.
    const receipt = this.receipts.get(room);
    if (receipt && fact.authorBot === true && !fact.conflictingMention && e.senderId === receipt.item.target &&
        e.replyToMessageId === receipt.quote && now-receipt.at<=ageLimit && fact.time >= receipt.at-1000) {
      this.receipts.delete(room);
      const text=e.text.trim().replace(/^@\S+\s*/u,'');
      const effect=inferEffect(text,receipt.value,receipt.item);
      if (failedReceipt(text) || (effect && effect===receipt.item.approved?.effect)) {
        receipt.finish(!!effect,now-receipt.at);
        this.status(key,room,effect?'目标机器人已引用回复，用途匹配':'目标机器人返回失败，未重试');
      }
      return true;
    }
    const queue = this.pending.get(room) ?? [];
    while (queue.length && now - queue[0].at >= ageLimit) queue.shift();
    this.pending.set(room, queue);

    // A missing author flag can be corroborated by Tencent's original bot
    // mention. It can never authorize a tool call or count as a strong demo.
    const possibleReply = fact.authorBot == null && !reserved && !e.directMentioned &&
      queue.some(q => q.target === e.senderId && (q.botMention || q.pattern.slot === 'observed'));
    if (bot || possibleReply) {
      if (e.directMentioned || fact.conflictingMention || fact.authorBot === false) return consume;
      const matches = queue.filter(q => q.target === e.senderId && q.time <= fact.time &&
        (e.replyToMessageId ? (q.index ?? q.id) === e.replyToMessageId : q.sender === fact.otherMember));
      if (matches.length !== 1) return consume;
      const q = matches[0];
      const confirmedBot = fact.authorBot === true || q.botMention;
      if (!confirmedBot && q.pattern.slot !== 'observed') return consume;
      if (fact.otherMember && fact.otherMember !== q.sender) return consume;
      const latency = fact.time - q.time;
      const windowMs = e.replyToMessageId ? ageLimit : replyWindow(room, q.target);
      if (latency > windowMs || now - q.at > windowMs) return consume;
      const image = e.attachments?.find(att => att.kind === 'image');
      const text = e.text.trim().replace(/^@\S+\s*/u, '');
      if (!image && !text) return consume;
      queue.splice(queue.indexOf(q), 1);
      room.seen = [...room.seen.slice(-126), digest(room, 'msg:' + q.id), id];
      // With no bot flag at either end, only keep a non-callable local
      // template. Do not interpret the content or hand off the image.
      const failed = confirmedBot && failedReceipt(text);
      const sample           = { quoted: !!e.replyToMessageId, actor: digest(room, 'sender:' + q.sender),
        value: digest(room, 'value:' + q.pattern.value), effect: confirmedBot ? inferEffect(text, q.pattern.value, q.pattern) : null,
        latency, image: !!image, failed, unverified: !q.human || fact.authorBot !== true };
      const item = learn(room, q.pattern, q.target, sample, now);
      store.saveSocialRoom(key, room);
      if (confirmedBot && item && image?.localPath && !failed && !sample.effect && room.analyzeImages) {
        void this.inspect(key, room, e, item, sample, image.localPath);
      }
      return true;
    }

    if (reserved && fact.authorBot !== false) {
      this.status(key, room, '腾讯未明确标识人类发送者，已跳过');
      return true;
    }
    if (reserved) {
      room.seen = [...room.seen.slice(-127), id];
      store.saveSocialRoom(key, room);
      const request = fact.selfOnly && fact.body.match(/^(?:请(?:帮我)?)?调用 +([a-zA-Z\p{Script=Han}]{2,12})(?: +([^ \r\n]{1,24}))?$/u);
      const item = request ? room.candidates.find(c => c.approved?.alias === request[1]) : undefined;
      const value = request && request[2] || '';
      if (!request || fact.otherMember || fact.conflictingMention || fact.peers?.length ||
          e.attachments?.length || e.replyToMessageId || e.replyToText || room.candidates.some(c => c.target === e.senderId) ||
          (item ? !item.approved || fact.time < item.approved.at || !renderCommand(item,value)
            : !store.toolBook(key).enabled || !this.deps.learning?.hasPurpose(key,request[1]))) {
        this.status(key, room, '请求格式、发送者或授权未通过，未发送');
      } else if (!this.running.has(room)) {
        this.running.add(room);
        void this.dispatch(key, room, e, item, request[1],value).catch(() => {
          this.status(key, room, '核验或投送失败，未重试');
        }).finally(() => this.running.delete(room));
      }
      return true;
    }
    if (fact.otherMember && fact.otherBot !== false && fact.otherMember !== e.senderId &&
        e.mentionsOtherOnly && !e.directMentioned && !fact.conflictingMention &&
        !queue.some(q => q.id === e.messageId)) {
      const pattern = parseExample(fact.body);
      if (pattern) {
        const example = { sender: e.senderId, target: fact.otherMember, at: now, time: fact.time,
          index: e.messageIndex, id: e.messageId, pattern, human: fact.authorBot === false,
          botMention: fact.otherBot === true };
        queue.push(example);
        // Drop even the final unmatched request in an idle room.
        setTimeout(() => {
          const i = queue.indexOf(example);
          if (i >= 0) queue.splice(i, 1);
        }, ageLimit).unref();
        if (queue.length > 48) queue.shift();
      }
    }
    return false;
  }

          async inspect(key        , room            , e       , item           , sample          , path        ) {
    const { store, models } = this.deps;
    const controller = new AbortController();
    const allowed = () => {
      const b = store.getBinding(key);
      const bot = store.getBot(e.botId);
      const settings = store.getSettings();
      return !controller.signal.aborted && !this.closed && store.socialRoom(key) === room &&
        room.analyzeImages === true && room.candidates.includes(item) && !item.rejected && item.samples.includes(sample) &&
        settings.globalEnabled && !settings.globalDryRun && bot?.enabled && !bot.dryRun &&
        b?.syncEnabled && !b.dryRun && b.chatId === e.chatId && b.botId === e.botId;
    };
    if (!models || this.inspections.size >= 3 || this.inspections.has(room) || !allowed()) return;
    this.inspections.set(room, controller);
    try {
      const config = store.getMediaConfig();
      if (!visionConfigured(config)) return;
      const day = new Date().toISOString().slice(0, 10);
      if (room.images?.day !== day) room.images = { day, seen: [] };
      if (room.images.seen.length >= 20) return;
      const cached = cachedImage(store.mediaDir, path, 4 * 1024 * 1024);
      if (!cached) return;
      const id = digest(room, 'image:' + cached.hash);
      if (room.images.seen.includes(id)) return;
      room.images.seen.push(id);
      store.saveSocialRoom(key, room);
      const result = await models.inspectReceipt(config, cached.image, controller.signal);
      if (!allowed() || !result) return;
      sample.visual = true;
      sample.failed = result === '失败';
      sample.effect = result === '失败' ? null : result;
      refreshEvidence(room, item, Date.now());
      store.saveSocialRoom(key, room);
    } catch {
      if (allowed()) this.status(key, room, '回执识图失败，保留未核实的配对记录');
    } finally {
      if (this.inspections.get(room) === controller) this.inspections.delete(room);
    }
  }

          status(key        , room            , status        ) {
    if (this.deps.store.socialRoom(key) !== room || room.lastStatus === status) return;
    room.lastStatus = status;
    this.deps.store.saveSocialRoom(key, room);
  }

          async dispatch(key        , room            , e       , target                       , purpose        , value        ) {
    const { store, live, learning } = this.deps;
    const binding = store.getBinding(key);
    const bridge = this.deps.bridge();
    const tools = this.registry;
    const transport = live(e.botId);
    const originalApproval = target?.approved;
    const day = new Date().toISOString().slice(0, 10);
    const active = () => {
      const bot = store.getBot(e.botId);
      const current = store.getBinding(key);
      const settings = store.getSettings();
      return !this.closed && !!binding && !!current && current.sessionId === binding.sessionId &&
        current.chatId === e.chatId && current.botId === e.botId && current.syncEnabled && !current.dryRun &&
        settings.globalEnabled && !settings.globalDryRun && !!bot?.enabled && !bot.dryRun &&
        live(e.botId) === transport && transport?.getStatus().state === 'connected' &&
        store.socialRoom(key) === room && Date.now() - e.qqEvent .time <= ageLimit &&
        this.registry===tools && !!this.deps.bridge();
    };
    const canSend = () => !!store.getBot(e.botId)?.markdownEnabled && !!transport?.sendGroupCommand;
    const budget = () => Date.now() - room.lastCall >= 60_000 && (room.day !== day || room.count < 20);
    if (!binding || !transport || !e.messageId || !active() || !budget() || (target && !canSend())) {
      return this.status(key, room, '检查连接、同步、演练模式、Markdown 和群调用限额');
    }
    const [major, minor, patch] = (bridge?.pluginVersion ?? '').split('.').map(Number);
    if (!bridge || !tools || !(major > 0 || minor > 6 || (minor === 6 && patch >= 1))) {
      return this.status(key, room, '需要 PsycheCore 0.6.1 或更高版本和 DSH 工具服务');
    }
    await bridge.ensureImScopeBound(binding.sessionId, e);
    const gate = await bridge.evaluateInbound({ sessionId: binding.sessionId, envelope: e, recentTurns: [],
      nowIso: e.receivedAtIso ?? new Date().toISOString() });
    if (!gate.shouldEnter || gate.fieldType !== 'public_group') return this.status(key, room, 'PsycheCore 已保持静默');
    const agent = await this.deps.agent(binding.sessionId);
    if (agent?.session?.id !== binding.sessionId || !active() || !budget()) return this.status(key, room, '群会话或权限已变化');
    // An explicit alias is pinned, including when its approval is withdrawn.
    // No automatic substitution after a failed, timed out or uncertain call.
    const route = target ? undefined : learning?.choose(key,agent,purpose,value,canSend(),e.qqEvent .time);
    const signal = AbortSignal.timeout(12_000);
    const valid = () => active() && !signal.aborted && (!route || !!learning?.current(key,agent,route));
    const spend = () => {
      room.count = room.day === day ? room.count + 1 : 1;
      room.day = day;
      room.lastCall = Date.now();
      room.lastStatus = '已提交一次，等待回执';
      store.saveSocialRoom(key, room);
    };
    if (route && !route.entry.learned && learning && this.deps.reply && valid()) {
      spend();
      const text = await learning.invoke(key,agent,route,signal,valid);
      const sent = text && valid() && await this.deps.reply(binding.sessionId,text,e.messageId,valid);
      return this.status(key,room,sent ? '已通过授权插件回复一次' : '插件未返回可投送结果或请求已过期，未改调其他入口');
    }
    const item = target ?? route?.entry.learned;
    const approval = target ? originalApproval : item?.approved;
    const command = item && renderCommand(item,value);
    if (!item || !command || !approval) return this.status(key,room,'本群没有符合条件的同用途入口');
    const allowed = () => valid() && budget() && canSend() && room.candidates.includes(item) &&
      item.approved === approval && !item.rejected && !describe(item).reason && describe(item).effect === approval.effect &&
      e.qqEvent .time >= approval.at && item.target !== e.senderId && validMember(item.target);
    if (!allowed()) return this.status(key,room,'指令授权已变化');
    const requestId = randomUUID();
    let spent = false;
    this.grants.set(requestId, {
      session: binding.sessionId,
      spend: async () => {
        if (!allowed() || !e.messageId) return false;
        spent = true;
        spend();
        const done = learning?.group(key,item);
        const at = Date.now();
        const args = [e.chatId,e.messageId,item.target,command]         ;
        let sent = false, quote                    ;
        try {
          if (transport.sendGroupCommandReceipt) ({sent,quote}=await transport.sendGroupCommandReceipt(...args));
          else sent=await transport.sendGroupCommand (...args);
        } finally {
          const finish = done?.(sent);
          if (quote && finish && valid()) {
            const receipt = {item,quote,at,value,finish};
            this.receipts.set(room,receipt);
            setTimeout(()=>{ if (this.receipts.get(room)===receipt) this.receipts.delete(room); },ageLimit).unref();
          }
        }
        this.status(key, room, sent ? '腾讯已接受一次投送，未验证对方执行' : '投送失败或结果未知，未重试');
        return sent;
      },
    });
    try {
      await tools.execute({ agent, signal, calls: [{ type: 'tool-call', id: randomUUID(), name: socialToolName,
        arguments: JSON.stringify({ requestId }) }] });
      if (!spent) this.status(key, room, '未获放行，请检查 DSH 陪伴工具群聊权限');
    } finally {
      this.grants.delete(requestId);
    }
  }
}


//# sourceURL=hub\social-tools.ts