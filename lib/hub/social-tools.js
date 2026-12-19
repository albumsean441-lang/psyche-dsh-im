import { randomUUID } from 'node:crypto';
import { describe, digest, inferEffect, learn, newRoom, parseExample, renderCommand, socialToolName, validMember,
                                                } from '../social.js';
                                                               
                                                                                                
                                                              

                
                                                                                       
                                       
  
                 
                               
                                       
                                             
                                             
  
                                                            
                 
                                        
                                           
  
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
                   running = new WeakSet            ();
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

  dispose() {
    this.closed = true;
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
      if (room) this.pending.delete(room);
      store.saveSocialRoom(key);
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
          room.candidates.some(c => c.approved?.alias === alias)) return invalid('别名应为本群唯一的 2 至 12 个汉字或字母');
      item.approved = { alias, effect, at: Date.now() };
    } else if (body.action === 'revoke' || body.action === 'reject' || body.action === 'restore') {
      delete item.approved;
      item.rejected = body.action === 'reject';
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
    const queue = this.pending.get(room) ?? [];
    while (queue.length && now - queue[0].at >= 30_000) queue.shift();
    this.pending.set(room, queue);

    if (bot) {
      const matches = queue.filter(q => q.target === e.senderId && q.time <= fact.time &&
        (e.replyToMessageId ? (q.index ?? q.id) === e.replyToMessageId
          : q.sender === fact.otherMember && now - q.at <= 8_000 && fact.time - q.time <= 8_000));
      if (matches.length !== 1 || fact.authorBot !== true || !e.text.trim()) return true;
      const q = matches[0];
      queue.splice(queue.indexOf(q), 1);
      room.seen = [...room.seen.slice(-126), digest(room, 'msg:' + q.id), id];
      learn(room, q.pattern, q.target, { quoted: !!e.replyToMessageId, actor: digest(room, 'sender:' + q.sender),
        value: digest(room, 'value:' + q.pattern.value), effect: inferEffect(e.text.trim(), q.pattern.value) }, now);
      store.saveSocialRoom(key, room);
      return true;
    }

    if (fact.authorBot !== false) {
      if (reserved) this.status(key, room, '腾讯未明确标识人类发送者，已跳过');
      return consume;
    }
    if (reserved) {
      room.seen = [...room.seen.slice(-127), id];
      store.saveSocialRoom(key, room);
      const request = fact.selfOnly && fact.body.match(/^(?:请(?:帮我)?)?调用 +([a-zA-Z\p{Script=Han}]{2,12})(?: +([^ \r\n]{1,24}))?$/u);
      const item = request && room.candidates.find(c => c.approved?.alias === request[1]);
      const command = item && request && renderCommand(item, request[2] ?? '');
      if (!command || !item || !item.approved || e.senderId === item.target ||
          room.candidates.some(c => c.target === e.senderId) || fact.time < item.approved.at) {
        this.status(key, room, '请求格式、发送者或授权未通过，未发送');
      } else if (!this.running.has(room)) {
        this.running.add(room);
        void this.dispatch(key, room, e, item, command).catch(() => {
          this.status(key, room, '核验或投送失败，未重试');
        }).finally(() => this.running.delete(room));
      }
      return true;
    }
    if (fact.otherMember && fact.otherMember !== e.senderId && e.mentionsOtherOnly && !e.directMentioned &&
        !queue.some(q => q.id === e.messageId)) {
      const pattern = parseExample(fact.body);
      if (pattern) {
        const example = { sender: e.senderId, target: fact.otherMember, at: now, time: fact.time,
          index: e.messageIndex, id: e.messageId, pattern };
        queue.push(example);
        // Drop even the final unmatched request in an idle room.
        setTimeout(() => {
          const i = queue.indexOf(example);
          if (i >= 0) queue.splice(i, 1);
        }, 30_000).unref();
        if (queue.length > 48) queue.shift();
      }
    }
    return false;
  }

          status(key        , room            , status        ) {
    if (this.deps.store.socialRoom(key) !== room || room.lastStatus === status) return;
    room.lastStatus = status;
    this.deps.store.saveSocialRoom(key, room);
  }

          async dispatch(key        , room            , e       , item           , command        ) {
    const { store, live } = this.deps;
    const binding = store.getBinding(key);
    const bridge = this.deps.bridge();
    const tools = this.registry;
    const transport = live(e.botId);
    const approval = item.approved;
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const allowed = () => {
      const bot = store.getBot(e.botId);
      const current = store.getBinding(key);
      const settings = store.getSettings();
      return !this.closed && binding && current && current.sessionId === binding.sessionId &&
        current.chatId === e.chatId && current.botId === e.botId && current.syncEnabled && !current.dryRun &&
        settings.globalEnabled && !settings.globalDryRun && bot?.enabled && !bot.dryRun && bot.markdownEnabled &&
        live(e.botId) === transport && transport?.getStatus().state === 'connected' &&
        store.socialRoom(key) === room && room.candidates.includes(item) && approval && item.approved === approval &&
        !describe(item).reason && item.target !== e.senderId && validMember(item.target) &&
        Date.now() - e.qqEvent .time <= ageLimit && Date.now() - room.lastCall >= 60_000 &&
        (room.day !== day || room.count < 20);
    };
    if (!binding || !transport?.sendGroupCommand || !allowed()) {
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
    if (agent?.session?.id !== binding.sessionId || !allowed()) return this.status(key, room, '群会话或权限已变化');
    const requestId = randomUUID();
    const signal = AbortSignal.timeout(12_000);
    let spent = false;
    this.grants.set(requestId, {
      session: binding.sessionId,
      spend: async () => {
        if (signal.aborted || !allowed() || !e.messageId || this.registry !== tools || !this.deps.bridge()) return false;
        spent = true;
        room.count = room.day === day ? room.count + 1 : 1;
        room.day = day;
        room.lastCall = Date.now();
        room.lastStatus = '已提交一次，等待腾讯回执';
        store.saveSocialRoom(key, room);
        const sent = await transport.sendGroupCommand (e.chatId, e.messageId, item.target, command);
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