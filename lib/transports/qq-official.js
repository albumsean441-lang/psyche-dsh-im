/**
 * Official Tencent QQ Bot Transport (`@tencent-connect/qqbot-nodejs` + `@tencent-connect/qqbot-connector`).
 *
 * Production safeguards built directly from Tencent QQ Open Platform 2026 rules:
 *   1. WebSocket long-lived gateway (zero public IP / zero HTTPS server required).
 *   2. Mobile QQ QR-code bot creation & credential retrieval (`QqQrLoginManager`).
 *   3. Accurate @mention normalization + non-@ group message capture when group owner authorizes.
 *   4. Passive reply budget tracking (C2C: 60m / 4 replies; Group: 5m / 5 replies) with
 *      collision-free incrementing 16-bit `msg_seq`.
 *   5. Markdown (`msg_type = 2`) with automatic plain-text fallback on bizCode 40034090.
 *   6. Rich media (`sendImage`, `sendFile`, `sendVoice` with SILK transcoding) + safe text fallback.
 */

import { randomUUID } from 'node:crypto';
import { validMember } from '../social.js';
import { displayLabel } from '../room-names.js';
                                                                                                
             
                      
                           
              
                         
                  
                     
import { QQ_OFFICIAL_CAPABILITIES } from '../types.js';
             
              
                           
                      
                      
                          
                        
                                                                  

function escapeMention(text        ) {
  return text.replace(/<(?=\s*(?:qqbot-at|@))/giu, '＜').replace(/@(everyone|all|全体成员)/giu, '＠$1');
}

const MARKDOWN_REJECTION_BIZ_CODES = new Set([40_034_090]);
const QUOTA_BIZ_CODES = new Set([40_093_002, 22009, 304023, 304045]);
const PROACTIVE_REFUSED_CODES = new Set([40_054_005, 11253, 11254]);

                               
                                                                                        
                                                              
                                             
               
                                                                                                             
                  
                                                                         
                    
                     
                                   
                                    
                   
             
                                                                         
                                                
                  
             
                                                                         
                                                
                  
            
                                                                         
                                                                   
                  
 

                                    
                                                                                                  
                                                                                                                   
                                    
                                     
                                                                                
                             
                
                                              
                                         
                               
                             
                                     
                                          
      
                                                                                    
                                                          
                                                               
 

function nextMsgSeqBase()         {
  const timePart = Date.now() % 100_000_000;
  const rand = Math.floor(Math.random() * 65_536);
  return (timePart ^ rand) & 0xffff;
}

export function classifyQqApiError(err         )   
                                                  
                           
                                       
  {
  const obj = err                                                                                                           ;
  const biz = Number(obj?.bizCode ?? obj?.code ?? 0);
  const httpStatus = Number(obj?.httpStatus ?? obj?.status ?? 0);
  const msg = err instanceof Error ? err.message : String(err ?? 'QQ API error');

  if (MARKDOWN_REJECTION_BIZ_CODES.has(biz)) {
    return { code: 'upstream_error', message: msg, isMarkdownRejected: true };
  }
  if (httpStatus === 429 || /rate\s*limit|too many|429/i.test(msg)) {
    return { code: 'rate_limited', message: msg, isMarkdownRejected: false };
  }
  if (QUOTA_BIZ_CODES.has(biz) || /quota|limit|配额|超频|40093002/i.test(msg)) {
    return { code: 'quota_exhausted', message: msg, isMarkdownRejected: false };
  }
  if (PROACTIVE_REFUSED_CODES.has(biz) || /主动|proactive|拒收|refus/i.test(msg)) {
    return { code: 'proactive_refused', message: msg, isMarkdownRejected: false };
  }
  return { code: 'upstream_error', message: msg, isMarkdownRejected: false };
}

function normalizeAttachments(rawAttachments                )                           {
  const attachments                           = [];
  for (const att of rawAttachments) {
    if (!att || typeof att !== 'object') continue;
    const ct = String(att.content_type ?? att.contentType ?? '').toLowerCase();
    const fn = typeof att.filename === 'string' ? att.filename : undefined;
    const kind                                 =
      ct.startsWith('image/') || /\.(?:png|jpe?g|gif|webp)$/i.test(fn ?? '')
        ? 'image'
        : ct.startsWith('audio/') || Boolean(att.voice_wav_url)
          ? 'audio'
          : ct.startsWith('video/')
            ? 'video'
            : 'file';
    const preferredUrl =
      kind === 'audio' && typeof att.voice_wav_url === 'string' && att.voice_wav_url.trim()
        ? att.voice_wav_url.trim()
        : typeof att.url === 'string'
          ? att.url
          : undefined;
    attachments.push({
      kind,
      fileName: fn,
      mimeType: kind === 'audio' && att.voice_wav_url ? 'audio/wav' : ct || undefined,
      sizeBytes: Number.isFinite(Number(att.size)) ? Number(att.size) : undefined,
      url: preferredUrl,
      asrText: typeof att.asr_refer_text === 'string' ? att.asr_refer_text.trim() : undefined,
    });
  }
  return attachments;
}

export function normalizeQqInboundMessage(
  rawMsg     ,
  botId        ,
  botMentionIds             ,
  ownerOpenid        ,
  aliasLookup              ,
)                                  {
  if (!rawMsg || typeof rawMsg !== 'object') return null;
  const groupId = rawMsg.groupOpenid ?? rawMsg.group_openid ?? rawMsg.raw?.group_openid;
  const isGroup = rawMsg.kind === 'group' || Boolean(groupId);
  const authorId = rawMsg.author?.member_openid ?? rawMsg.author?.id ?? rawMsg.senderId ??
    rawMsg.raw?.author?.member_openid ?? rawMsg.authorId ?? '';
  const chatId = String(isGroup ? (groupId ?? rawMsg.targetId ?? '') : authorId).trim();
  const senderId = String(authorId).trim();
  if (!chatId || (!isGroup && !senderId)) return null;

  const mentions = Array.isArray(rawMsg.mentions) ? rawMsg.mentions : [];
  const mentionNameById = new Map                ();
  for (const m of mentions) {
    const ids = [m?.id, m?.user_openid, m?.member_openid].filter(
      (x)              => typeof x === 'string' && x.trim().length > 0,
    );
    if (m?.is_you === true) {
      for (const candidate of ids) botMentionIds.add(candidate.trim());
    } else {
      const label = displayLabel(m?.member_nickname, m?.nickname, m?.username);
      for (const candidate of ids) {
        const cleanId = candidate.trim();
        if (label) mentionNameById.set(cleanId, label);
      }
    }
  }

  const rawContent = String(rawMsg.content ?? '');
  const rawOriginal = String(rawMsg.raw?.content ?? '');
  const markerRe = /<@!?([^<>\s]+)>/gu;
  const allMarkers = [...`${rawContent}\n${rawOriginal}`.matchAll(markerRe)].map((m) => m[1]);
  const selfMentionInText = allMarkers.some((id) => botMentionIds.has(id));
  const addressed =
    !isGroup ||
    rawMsg.rawEventType === 'GROUP_AT_MESSAGE_CREATE' ||
    mentions.some((m     ) => m?.is_you === true) ||
    selfMentionInText;

  const otherMarkerPresent = allMarkers.some((id) => !botMentionIds.has(id));
  const otherMentionObjPresent = mentions.some((m     ) => m?.is_you !== true && m?.scope !== 'all');
  const mentionsOtherOnly = isGroup && !addressed && (otherMarkerPresent || otherMentionObjPresent);

  let cleanText = rawContent
    .replace(/<@!?([^<>\s]+)>[ \t]*/gu, (_full, id        ) => {
      if (botMentionIds.has(id)) return '';
      const supplied = mentionNameById.get(id);
      const resolved = displayLabel(aliasLookup?.(id, isGroup ? chatId : undefined, supplied), supplied);
      return resolved ? `@${resolved} ` : `@成员(${id.slice(0, 6)}) `;
    })
    .trim();

  const attachments = normalizeAttachments(Array.isArray(rawMsg.attachments) ? rawMsg.attachments : []);

  // Strip QQ sanitizer's placeholder "【表情: 未知表情】" when an image attachment is already attached
  if (attachments.some((a) => a.kind === 'image')) {
    cleanText = cleanText.replace(/^【表情:\s*未知表情】$/u, '').trim();
  }

  // Extract quoted message reference (including quoted voice ASR text)
  let replyToMessageId                    ;
  let replyToText                    ;
  let replyImages                                      ;
  if (typeof rawMsg.refMsgIdx === 'string' && rawMsg.refMsgIdx.trim()) {
    replyToMessageId = rawMsg.refMsgIdx.trim();
    const el = Array.isArray(rawMsg.msgElements) ? rawMsg.msgElements[0] : null;
    if (el) {
      const elAtts = Array.isArray(el.attachments) ? el.attachments : [];
      const images = normalizeAttachments(elAtts).filter((a) => a.kind === 'image').slice(0, 4);
      if (images.length) replyImages = images;
      const quotedAsr = elAtts
        .map((a     ) => (typeof a?.asr_refer_text === 'string' ? a.asr_refer_text.trim() : ''))
        .filter(Boolean)
        .join('\n');
      replyToText = quotedAsr || (typeof el.content === 'string' ? el.content.trim() : undefined);
    }
  }

  // Combine text with QQ native voice ASR transcript if message is voice-only
  const voiceAsr = attachments
    .filter((a) => a.kind === 'audio' && a.asrText)
    .map((a) => a.asrText )
    .join('\n');
  const finalText = cleanText || (voiceAsr ? `[语音转写] ${voiceAsr}` : '');

  const isOwner = Boolean(senderId && ownerOpenid && (ownerOpenid === '*' || senderId === ownerOpenid));
  const single = mentions.length === 1 && mentions[0]?.scope !== 'all' ? mentions[0] : null;
  const member = single?.member_openid;
  const conflict = mentions.length > 1 || mentions.some((m     ) => m?.scope === 'all') ||
    allMarkers.some(id => ![member, single?.id, single?.user_openid].includes(id));
  const original = (rawOriginal || rawContent).trim();
  const prefix = original.match(/^<@!?([^<>\s]+)>[ \t]*/u);
  const body = original.slice(prefix?.[0].length ?? 0);
  const singleBody = !/[<>\r\n@]/.test(body) && !attachments.length && !replyToMessageId;
  const botFlag = rawMsg.raw?.author?.bot ?? rawMsg.senderIsBot ?? rawMsg.author?.isBot ?? rawMsg.author?.bot;
  // Only provider metadata is evidence. Never parse a displayed @name or quoted text.
  const peers                                                                                   = [];
  const verifiedMentions = Array.isArray(rawMsg.raw?.mentions) && rawMsg.raw.mentions.length
    ? rawMsg.raw.mentions : mentions;
  if (isGroup && verifiedMentions.length <= 32) {
    for (const m of verifiedMentions) {
      const id = m?.member_openid ?? m?.id;
      if (m?.is_you || m?.scope === 'all' || !validMember(id) || /^(all|everyone)$/i.test(id) ||
          id === senderId || [id, m?.id, m?.user_openid].some(v => botMentionIds.has(v))) continue;
      peers.push({ id, name: displayLabel(m.member_nickname, m.nickname, m.username),
        bot: !!(m.bot || m.is_bot || m.isBot), needsWitness: !m.member_openid });
    }
  }
  const qqEvent = isGroup ? {
    peers,
    authorBot: typeof botFlag === 'boolean' ? botFlag : undefined,
    selfOnly: singleBody && addressed && !otherMarkerPresent && !otherMentionObjPresent &&
      (single?.is_you === true || (!mentions.length && rawMsg.rawEventType === 'GROUP_AT_MESSAGE_CREATE')),
    conflictingMention: conflict || !!(single && !validMember(member)),
    otherBot: typeof single?.bot === 'boolean' ? single.bot : undefined,
    otherMember: !addressed && single && !conflict && validMember(member) && !botMentionIds.has(member) &&
      (!prefix || [member, single.id, single.user_openid].includes(prefix[1])) ? member : undefined,
    body: singleBody ? body : '',
    time: Date.parse(rawMsg.timestamp),
  } : undefined;
  const peerMentionOnly = Boolean(senderId && mentionsOtherOnly && !replyToMessageId && !replyImages?.length &&
    !attachments.length && !mentions.some((m     ) => m?.scope === 'all') &&
    !allMarkers.some(id => /^(all|everyone)$/i.test(id)) &&
    !(rawContent + rawOriginal).replace(markerRe, '').trim());
  const resolvedMessageId = String(rawMsg.messageId ?? rawMsg.replyTarget?.msgId ?? rawMsg.id ?? '').trim() || undefined;
  // qqbot-nodejs maps username to author.name, but retains the full event in raw.
  const card = isGroup ? displayLabel(rawMsg.raw?.author?.member_nickname, rawMsg.author?.member_nickname,
    rawMsg.author?.memberNickname) : undefined;
  const resolvedSenderName = card ?? displayLabel(rawMsg.author?.name, rawMsg.senderName,
    rawMsg.author?.username, rawMsg.raw?.author?.username, rawMsg.raw?.author?.nickname);
  const vocative = isGroup && !addressed && rawContent.match(
    /^<@!?([^<>\s]+)>\s*([\p{L}\p{N}·_-]{2,12})[，,、]\s*[^<>]+$/u);
  const addressedMember = vocative && !/^(all|everyone)$/i.test(vocative[1])
    ? { id: vocative[1], name: vocative[2] } : undefined;

  return {
    platform: 'qq_official',
    botId,
    chatId,
    conversationType: isGroup ? 'group' : 'direct',
    senderId,
    senderName: resolvedSenderName,
    groupCardPresent: Boolean(card),
    addressedMember,
    ...(qqEvent ? { qqEvent } : {}),
    messageId: resolvedMessageId,
    messageIndex: typeof rawMsg.msgIdx === 'string' ? rawMsg.msgIdx.trim() || undefined : undefined,
    text: finalText,
    directMentioned: addressed,
    mentionsOtherOnly,
    peerMentionOnly,
    isOwner,
    isThirdPartyBot: Boolean(rawMsg.author?.isBot || rawMsg.senderIsBot || rawMsg.author?.bot || rawMsg.raw?.author?.bot),
    replyToMessageId,
    replyToText,
    replyImages,
    attachments: attachments.length > 0 ? attachments : undefined,
    receivedAtIso:
      typeof rawMsg.timestamp === 'string' && rawMsg.timestamp
        ? rawMsg.timestamp
        : new Date().toISOString(),
  };
}

                            
                                     
                  
                      
                 
                                                                                   
                       
 

// All QQ transports in a hub use its media pipeline. Count in-flight fetches,
// not messages or rooms. An ignored abort must not refund a permit early.
const prefetchPools = new WeakMap                                                                      ();
const MAX_FETCHES = 8;
const MAX_WAITING_FETCHES = 256;

function prefetchOne(media                        , item                        , signal             ) {
  const pool = prefetchPools.get(media) ?? { active:0, waiting:new Set            () };
  prefetchPools.set(media,pool);
  if (signal.aborted || pool.waiting.size >= MAX_WAITING_FETCHES) return Promise.resolve(item);
  return new Promise                        (resolve => {
    const cancel = () => {
      pool.waiting.delete(run);
      resolve(item);
    };
    const run = async () => {
      signal.removeEventListener('abort',cancel);
      pool.waiting.delete(run);
      pool.active++;
      try {
        const [cached] = await media.prefetchInboundAttachments([item],signal);
        resolve(cached ?? item);
      } catch {
        resolve(item);
      } finally {
        pool.active--;
        pool.waiting.values().next().value?.();
      }
    };
    if (pool.active < MAX_FETCHES) void run();
    else {
      signal.addEventListener('abort',cancel,{ once:true });
      pool.waiting.add(run);
    }
  });
}

export class QqOfficialTransport                        {
           botId        ;
           platform = 'qq_official'         ;
           capabilities                      = QQ_OFFICIAL_CAPABILITIES;

          config             ;
                   media                        ;
                   deps                   ;
                   aliasLookup              ;
                   logger                                                                                               ;

          bot                      = null;
          abortController                         = null;
          runTask                       = null;
          state                           = 'idle';
          lastError                = null;
          lastConnectedAt                = null;
          nonMentionGroupObserved = false;
                   botMentionIds = new Set        ();
                   inboundListeners = new Set                                                               ();
                   waitingGroups = new Map                            ();
                   statusListeners = new Set                                       ();

  constructor(params   
                                 
                                           
                                      
                                       
                                                                                                                    
   ) {
    this.botId = params.config.botId;
    this.config = params.config;
    this.media = params.media;
    this.deps = params.deps ?? {};
    this.aliasLookup = params.aliasLookup;
    this.logger = params.logger ?? console;
    if (params.config.appId) this.botMentionIds.add(params.config.appId);
  }

  updateConfig(next             )       {
    this.config = next;
    if (next.appId) this.botMentionIds.add(next.appId);
  }

  getStatus()                          {
    return {
      botId: this.botId,
      platform: this.platform,
      state: this.state,
      lastError: this.lastError,
      lastConnectedAt: this.lastConnectedAt,
      nonMentionGroupObserved: this.nonMentionGroupObserved,
    };
  }

          publishStatus(nextState                          , errMsg                = null)       {
    this.state = nextState;
    this.lastError = errMsg;
    if (nextState === 'connected') {
      this.lastConnectedAt = new Date().toISOString();
    }
    const snap = this.getStatus();
    for (const fn of this.statusListeners) {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    }
  }

  onInbound(listener                                                                    )             {
    this.inboundListeners.add(listener);
    return () => this.inboundListeners.delete(listener);
  }

  onStatus(listener                                           )             {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  async start()                                   {
    if (this.state === 'connected' && this.bot) return this.getStatus();
    await this.stop();
    if (!this.config.appId || !this.config.appSecret) {
      this.publishStatus('error', '缺少 QQ 官方机器人 AppID 或 AppSecret');
      return this.getStatus();
    }

    this.publishStatus('connecting', null);
    const sdkLogger = {
      error: (...a       ) => this.logger.error?.('[companion-im:qq]', ...a),
      warn: (...a       ) => this.logger.warn?.('[companion-im:qq]', ...a),
      info: (...a       ) => this.logger.info?.('[companion-im:qq]', ...a),
      debug: () => {},
    };

    let bot              ;
                                                                      
    let sanitizerMw                    = null;
    let typingMw                    = null;

    if (this.deps.createBot) {
      bot = await this.deps.createBot({
        appId: this.config.appId,
        appSecret: this.config.appSecret,
        accountId: this.config.botId,
        logger: sdkLogger,
        transport: 'websocket',
        tokenPrefetch: 'sync',
        markdownSupport: false,
      });
      sanitizerMw = this.deps.createContentSanitizer ? await this.deps.createContentSanitizer() : null;
      typingMw = this.deps.createTypingIndicator
        ? await this.deps.createTypingIndicator((ctx) => ctx?.message?.kind === 'c2c')
        : null;
    } else {
      const sdk = await import('@tencent-connect/qqbot-nodejs');
      bot = new sdk.QQBot({
        appId: this.config.appId,
        appSecret: this.config.appSecret,
        accountId: this.config.botId,
        logger: sdkLogger,
        transport: 'websocket',
        tokenPrefetch: 'sync',
        markdownSupport: false,
      })                           ;
      if (typeof sdk.contentSanitizer === 'function') {
        sanitizerMw = sdk.contentSanitizer({ parseFaceTags: true });
      }
      if (typeof sdk.typingIndicator === 'function') {
        typingMw = sdk.typingIndicator({
          keepAlive: true,
          predicate: (ctx     ) => ctx?.message?.kind === 'c2c',
        });
      }
    }

    const abort = new AbortController();
    this.abortController = abort;
    this.bot = bot;

    if (sanitizerMw && typeof bot.use === 'function') bot.use(sanitizerMw);
    if (typingMw && typeof bot.use === 'function') bot.use(typingMw);

    let resolveReady             ;
    let rejectReady                         ;
    const readyPromise = new Promise      ((res, rej) => {
      resolveReady = res;
      rejectReady = rej;
    });

    const handleReady = (data      ) => {
      if (typeof data?.user?.id === 'string' && data.user.id.trim()) {
        this.botMentionIds.add(data.user.id.trim());
      }
      this.publishStatus('connected', null);
      resolveReady();
    };
    bot.on('ready', handleReady);
    bot.on('resumed', handleReady);
    bot.on('error', (err         ) => {
      const msg = err instanceof Error ? err.message : String(err ?? 'QQ WebSocket error');
      if (this.state !== 'connected') {
        rejectReady(err);
      }
      this.publishStatus('error', msg);
    });
    bot.on('message', (_ctx     , rawMsg     ) => {
      void this.handleRawInbound(rawMsg, abort.signal);
    });

    const runTask = Promise.resolve().then(() => bot.start(abort.signal));
    this.runTask = runTask;
    runTask.catch((err) => {
      if (abort.signal.aborted) return;
      rejectReady(err);
      this.publishStatus('error', err instanceof Error ? err.message : String(err));
    });

    let timer                                           ;
    try {
      await Promise.race([
        readyPromise,
        new Promise      ((_, reject) => {
          timer = setTimeout(() => reject(new Error('QQ 官方 WebSocket 连接超时 (20s)')), 20_000);
        }),
      ]);
      return this.getStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.publishStatus('error', msg);
      await this.stop();
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

          async handleRawInbound(rawMsg     , signal             )                {
    const normalized = normalizeQqInboundMessage(
      rawMsg,
      this.botId,
      this.botMentionIds,
      this.config.ownerOpenid,
      this.aliasLookup,
    );
    if (!normalized) return;

    if (normalized.conversationType === 'group' && !normalized.directMentioned && !this.nonMentionGroupObserved) {
      this.nonMentionGroupObserved = true;
      this.publishStatus(this.state, this.lastError);
    }

    if (signal.aborted) return;
    if (normalized.conversationType === 'group') {
      this.queueGroupInbound(normalized, signal);
      return;
    }
    await new Promise      (resolve => this.fetchMedia(normalized, signal, finalEnv => {
      if (!signal.aborted) this.emitInbound(finalEnv);
      resolve();
    }));
  }

          fetchMedia(env                          , signal             , emit                                       ) {
    const controller = new AbortController();
    const stop = AbortSignal.any([signal, controller.signal]);
    const attachments = env.attachments?.slice();
    const replyImages = env.replyImages?.slice();
    const finish = () => {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      controller.abort();
      emit({ ...env, attachments, replyImages });
    };
    // The download deadline belongs to this message. A later chat event
    // must not cancel it or erase attachments that finished independently.
    const timer = setTimeout(finish, 15_000);
    const fetch = (items                           ) => items?.map(async (item,index) => {
      const cached = await prefetchOne(this.media,item,stop);
      if (!stop.aborted) items[index] = cached;
    }) ?? [];
    void Promise.all([...fetch(attachments), ...fetch(replyImages)]).then(finish);
    return finish;
  }

  // Download concurrently, but release events in socket order per room. A
  // caption that arrived before a picture finished must not overtake it.
          queueGroupInbound(env                          , signal             ) {
    const arrived = Date.now();
    const room = env.chatId;
    const hasMedia = !!(env.attachments?.length || env.replyImages?.length);
    const queue = this.waitingGroups.get(room) ?? [];
    if (queue.length >= 32) queue[0].release?.();
    if (!queue.length && (!hasMedia || this.waitingGroups.size >= 128)) {
      this.emitInbound(env, arrived);
      return;
    }
    // Preserve the original metadata on timeout. A late download must not
    // emit a second event. Bound both the per-room backlog and the room count.
    this.waitingGroups.set(room, queue);
    const slot                   = { envelope: env, arrived, signal, ready: !hasMedia };
    queue.push(slot);
    if (!hasMedia) return;

    slot.release = this.fetchMedia(env,signal,result => {
      slot.ready = true;
      slot.release = undefined;
      slot.envelope = result;
      while (queue[0]?.ready) {
        const next = queue.shift() ;
        if (!next.signal.aborted) this.emitInbound(next.envelope, next.arrived);
      }
      if (!queue.length) this.waitingGroups.delete(room);
    });
  }

          emitInbound(finalEnv                          , arrivedAtMs         ) {
    for (const listener of this.inboundListeners) {
      try {
        listener(finalEnv, arrivedAtMs);
      } catch (err) {
        this.logger.error?.('[companion-im:qq] inbound listener failed:', err);
      }
    }
  }

  async stop()                {
    const bot = this.bot;
    const runTask = this.runTask;
    this.abortController?.abort();
    for (const queue of this.waitingGroups.values()) {
      for (const slot of [...queue]) slot.release?.();
    }
    this.waitingGroups.clear();
    this.abortController = null;
    this.bot = null;
    this.runTask = null;
    try {
      bot?.stop();
    } catch {
      // ignore stop errors
    }
    await Promise.race([
      runTask?.catch(() => undefined) ?? Promise.resolve(),
      new Promise      ((r) => setTimeout(r, 1500)),
    ]);
    this.publishStatus('idle', null);
  }

          buildSdkTarget(target                     )   
                                                                                     
                                        
    {
    const scope = target.conversationType === 'group' ? 'group' : 'c2c';
    const maxPassive =
      scope === 'group'
        ? this.capabilities.maxPassiveBubblesGroup
        : this.capabilities.maxPassiveBubblesPrivate;
    const used = target.passiveRepliesUsed ?? 0;
    const canUsePassive = Boolean(target.passiveMsgId) && used < maxPassive;
    return {
      sdkTarget: canUsePassive
        ? { scope, targetId: target.chatId, msgId: target.passiveMsgId  }
        : { scope, targetId: target.chatId },
      usedPassiveWindow: canUsePassive,
    };
  }

          receiptKeys(res     ) {
    const id = res?.id ?? res?.msg_id ?? res?.message?.id ?? res?.data?.id;
    // Incoming QQ refMsgIdx addresses the sent ref_idx, not its passive msg_id.
    const quote = res?.ext_info?.ref_idx ?? res?.refIdx ?? res?.data?.ext_info?.ref_idx ?? res?.message?.ext_info?.ref_idx;
    return {
      providerMessageId: typeof id === 'string' && id.trim() ? id.trim() : undefined,
      providerQuoteId: typeof quote === 'string' && quote.trim() ? quote.trim() : null,
    };
  }

          async sendPlain(
    sdkTarget                                                              ,
    text        ,
    msgSeq        ,
  )               {
    if (!this.bot) throw new Error('QQ bot not connected');
    if (sdkTarget.scope === 'group') text = escapeMention(text);
    if (typeof this.bot.send === 'function') {
      return this.bot.send({
        target: sdkTarget,
        msgType: 0,
        content: text,
        extra: { msg_seq: msgSeq },
      });
    }
    return this.bot.sendText(sdkTarget, text);
  }

  async sendGroupCommand(group        , replyId        , member        , command        )                   {
    return (await this.sendGroupCommandReceipt(group,replyId,member,command)).sent;
  }

  async sendGroupCommandReceipt(group        , replyId        , member        , command        ) {
    if (!this.config.markdownEnabled || this.state !== 'connected' || !this.bot?.send || !group || !replyId ||
        !validMember(member) || this.botMentionIds.has(member) || !/^[\p{Script=Han}a-zA-Z0-9 /!#*+-]{1,36}$/u.test(command)) return {sent:false};
    try {
      const result = await this.bot.send({
        target: { scope: 'group', targetId: group, msgId: replyId },
        msgType: 2,
        markdown: { content: '<qqbot-at-user id="' + member + '" /> ' + command },
        extra: { msg_seq: nextMsgSeqBase() & 0xffff },
      });
      return {sent:true,quote:this.receiptKeys(result).providerQuoteId ?? undefined};
    } catch {
      // An ambiguous network result spends the request. No text or proactive retry.
      return {sent:false};
    }
  }

  async sendSegment(
    target                     ,
    segment                 ,
    signal              ,
  )                               {
    if (!this.bot || this.state !== 'connected') {
      return { ok: false, usedPassiveWindow: false, errorCode: 'not_connected', errorMessage: 'QQ 机器人未连接' };
    }
    signal?.throwIfAborted();
    const { sdkTarget, usedPassiveWindow } = this.buildSdkTarget(target);
    if (target.requirePassiveImage && (!usedPassiveWindow || segment.kind !== 'image' ||
        !segment.localPath || segment.url || typeof this.bot.sendImage !== 'function')) {
      return {ok:false,usedPassiveWindow:false,errorCode:'proactive_refused'};
    }
    const msgSeq = (nextMsgSeqBase() + (target.msgSeqOffset ?? segment.index ?? 0)) & 0xffff;

    try {
      if (segment.kind === 'text') {
        const useMd = (target.preferMarkdown ?? this.config.markdownEnabled) && typeof this.bot.send === 'function';
        if (useMd) {
          try {
            const res = await this.bot.send ({
              target: sdkTarget,
              msgType: 2,
              markdown: { content: sdkTarget.scope === 'group' ? escapeMention(segment.text) : segment.text },
              extra: { msg_seq: msgSeq },
            });
            return { ok: true, ...this.receiptKeys(res), usedPassiveWindow };
          } catch (mdErr) {
            const classified = classifyQqApiError(mdErr);
            if (!classified.isMarkdownRejected) {
              return {
                ok: false,
                usedPassiveWindow,
                errorCode: classified.code,
                errorMessage: classified.message,
              };
            }
            const plainRes = await this.sendPlain(sdkTarget, segment.text, (msgSeq + 1) & 0xffff);
            return {
              ok: true,
              ...this.receiptKeys(plainRes),
              usedPassiveWindow,
              degradedToText: true,
            };
          }
        }
        const res = await this.sendPlain(sdkTarget, segment.text, msgSeq);
        return { ok: true, ...this.receiptKeys(res), usedPassiveWindow };
      }

      if (segment.kind === 'image' || segment.kind === 'sticker') {
        if (typeof this.bot.sendImage === 'function' && (segment.localPath || segment.url)) {
          try {
            const res = await this.bot.sendImage(sdkTarget, {
              localPath: segment.localPath,
              url: segment.url,
            });
            if (target.requirePassiveImage && !this.receiptKeys(res).providerMessageId) {
              return {ok:false,usedPassiveWindow,errorCode:'upstream_error'};
            }
            return { ok: true, ...this.receiptKeys(res), usedPassiveWindow };
          } catch (imgErr) {
            if (target.requirePassiveImage) return {ok:false,usedPassiveWindow,errorCode:'upstream_error'};
            const fallbackLabel =
              segment.kind === 'sticker' ? `[表情:${segment.tag}]` : `[图片:${segment.alt ?? '图片'}]`;
            const plainRes = await this.sendPlain(sdkTarget, fallbackLabel, (msgSeq + 1) & 0xffff);
            return {
              ok: true,
              ...this.receiptKeys(plainRes),
              usedPassiveWindow,
              degradedToText: true,
              errorMessage: imgErr instanceof Error ? imgErr.message : String(imgErr),
            };
          }
        }
        const fallbackLabel = segment.kind === 'sticker' ? `[表情:${segment.tag}]` : `[图片]`;
        const res = await this.sendPlain(sdkTarget, fallbackLabel, msgSeq);
        return { ok: true, ...this.receiptKeys(res), usedPassiveWindow, degradedToText: true };
      }

      if (segment.kind === 'voice') {
        const prepared = await this.media.prepareVoiceForQq({
          localPath: segment.localPath,
          audioBase64: segment.audioBase64,
          mimeType: segment.mimeType,
        });
        signal?.throwIfAborted();
        if (prepared.ok && prepared.localPath && typeof this.bot.sendVoice === 'function') {
          try {
            const res = await this.bot.sendVoice(sdkTarget, { localPath: prepared.localPath });
            return { ok: true, ...this.receiptKeys(res), usedPassiveWindow };
          } catch (voiceErr) {
            signal?.throwIfAborted();
            if (segment.textAlreadySent) throw voiceErr;
            // Only a voice-only reply needs a second chance as plain text.
            const plainRes = await this.sendPlain(sdkTarget, segment.text, (msgSeq + 1) & 0xffff);
            return {
              ok: true,
              ...this.receiptKeys(plainRes),
              usedPassiveWindow,
              degradedToText: true,
              errorMessage: voiceErr instanceof Error ? voiceErr.message : String(voiceErr),
            };
          }
        }
        if (segment.textAlreadySent) return { ok: false, usedPassiveWindow: false, errorCode: 'upstream_error', errorMessage: '语音不可用，保留已发文字' };
        const res = await this.sendPlain(sdkTarget, segment.text, msgSeq);
        return { ok: true, ...this.receiptKeys(res), usedPassiveWindow, degradedToText: true };
      }

      if (segment.kind === 'file') {
        if (typeof this.bot.sendFile === 'function') {
          const res = await (this.bot.sendFile       )(
            sdkTarget,
            { localPath: segment.localPath },
            segment.fileName ? { fileName: segment.fileName } : undefined,
          );
          return { ok: true, ...this.receiptKeys(res), usedPassiveWindow };
        }
        return { ok: false, usedPassiveWindow, errorCode: 'upstream_error', errorMessage: 'SDK 不支持文件发送' };
      }

      return { ok: false, usedPassiveWindow, errorCode: 'upstream_error', errorMessage: 'Unsupported segment kind' };
    } catch (err) {
      const classified = classifyQqApiError(err);
      return {
        ok: false,
        usedPassiveWindow,
        errorCode: classified.code,
        errorMessage: classified.message,
      };
    }
  }

  async sendProactiveText(
    target                                           ,
    text        ,
    signal              ,
  )                               {
    return this.sendSegment(
      { ...target, passiveMsgId: null, preferMarkdown: false },
      { kind: 'text', index: 0, text, delayMs: 0 },
      signal,
    );
  }
}

                                         
                        
                                                                                                
                                
                                    
                                
                                
                                
                             
                             
 

/**
 * Manages mobile QQ QR-code bot creation & credential retrieval via
 * `@tencent-connect/qqbot-connector`.
 */
export class QqQrLoginManager {
                   deps                   ;
                   onCredentialsReady          
                  
                      
                        
                     
                            ;
                   onUpdate                                         ;
          current   
                                 
                           
                                  
           = null;

  constructor(params   
                                      
                                         
                    
                        
                          
                       
                               
                                                               
   ) {
    this.deps = params.deps ?? {};
    this.onCredentialsReady = params.onCredentialsReady;
    this.onUpdate = params.onUpdate;
  }

  getCurrent()                                {
    return this.current ? { ...this.current.snap } : null;
  }

  cancel()       {
    if (!this.current) return;
    try {
      this.current.dispose?.();
    } catch {
      // ignore dispose error
    }
    this.current.abort.abort();
    this.patch({ status: 'cancelled', qrDataUrl: null, error: '用户已取消扫码' });
  }

          patch(updates                                 )       {
    if (!this.current) return;
    this.current.snap = {
      ...this.current.snap,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    this.onUpdate?.({ ...this.current.snap });
  }

  async start()                                  {
    if (this.current && (this.current.snap.status === 'starting' || this.current.snap.status === 'waiting_scan')) {
      this.current.abort.abort();
    }
    const now = new Date().toISOString();
    const abort = new AbortController();
    const qrId = `qr_${randomUUID().slice(0, 10)}`;
    this.current = {
      abort,
      snap: {
        qrId,
        status: 'starting',
        qrUrl: null,
        qrDataUrl: null,
        botId: null,
        appId: null,
        error: null,
        createdAt: now,
        updatedAt: now,
      },
    };
    this.onUpdate?.({ ...this.current.snap });

    const renderDataUrl = async (url        )                         => {
      try {
        if (this.deps.renderQrDataUrl) return await this.deps.renderQrDataUrl(url);
        const qrMod = await import('qrcode');
        const toDataURL = qrMod.toDataURL ?? qrMod.default?.toDataURL;
        return typeof toDataURL === 'function' ? await toDataURL(url, { width: 220, margin: 1 }) : null;
      } catch {
        return null;
      }
    };

    const runner = async () => {
      try {
        const startFn =
          this.deps.startQrConnect ??
          (await import('@tencent-connect/qqbot-connector')).startQrConnect;
        if (typeof startFn !== 'function') {
          throw new Error('@tencent-connect/qqbot-connector startQrConnect 不可用');
        }
        const handleQrUrl = (qrUrl        ) => {
          if (abort.signal.aborted || !qrUrl) return;
          void renderDataUrl(qrUrl).then((qrDataUrl) => {
            if (abort.signal.aborted) return;
            this.patch({ status: 'waiting_scan', qrUrl, qrDataUrl });
          });
        };
        const disposeFn = await startFn(
          {
            onQrDisplayed: handleQrUrl,
            onQrCode: handleQrUrl,
            onQrExpired: () => {
              if (abort.signal.aborted) return;
              this.patch({ status: 'starting', error: '二维码已过期，正在刷新…' });
            },
            onScanned: () => {
              if (abort.signal.aborted) return;
              this.patch({ status: 'scanned' });
            },
            onSuccess: (rawCred     ) => {
              if (abort.signal.aborted) return;
              const cred = Array.isArray(rawCred) ? rawCred[0] : rawCred;
              const appId = String(cred?.appId ?? cred?.appid ?? '').trim();
              const appSecret = String(cred?.appSecret ?? cred?.secret ?? cred?.app_secret ?? '').trim();
              const userOpenid = typeof cred?.userOpenid === 'string' && cred.userOpenid.trim() ? cred.userOpenid.trim() : undefined;
              const botName = typeof cred?.botName === 'string' ? cred.botName : undefined;
              if (!appId || !appSecret) {
                this.patch({ status: 'failed', error: '扫码回调缺少 AppID 或 AppSecret' });
                return;
              }
              void this.onCredentialsReady({ appId, appSecret, userOpenid, botName })
                .then((bot) => {
                  this.patch({ status: 'success', qrDataUrl: null, botId: bot.botId, appId: bot.appId, error: null });
                })
                .catch((err) => {
                  this.patch({ status: 'failed', error: err instanceof Error ? err.message : String(err) });
                });
            },
            onFailure: (err         ) => {
              if (abort.signal.aborted) return;
              this.patch({
                status: 'failed',
                error: err instanceof Error ? err.message : String(err ?? '扫码失败'),
              });
            },
          },
          {
            displayQrCodeToConsole: false,
            source: 'deepseek-harness',
            signal: abort.signal,
          },
        );
        if (typeof disposeFn === 'function' && this.current?.abort === abort) {
          this.current.dispose = disposeFn;
        }
      } catch (err) {
        if (!abort.signal.aborted) {
          this.patch({
            status: 'failed',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    };

    void runner();
    return { ...this.current.snap };
  }
}


//# sourceURL=transports\qq-official.ts