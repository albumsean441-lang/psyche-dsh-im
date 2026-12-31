/**
 * Companion Session Hub — core orchestrator for `dsh-companion-im`.
 *
 * Bridges:
 *   - Pluggable `ImTransport` instances (Phase 1: Official Tencent QQ Bot WebSocket + QR login)
 *   - DeepSeek Harness host services (`workspaceRegistry`, `sessionController`, `agents`, `session/event`)
 *   - `psyche-core` (`PsycheCompanionBridgeService` via Cordis `'psycheCompanion'` or global symbol)
 *   - Frontend IM UI (deeply coupled session-window slots + full-page workbench via SSE & HTTP)
 *
 * Implements:
 *   - Burst debouncing + 0ms silent group gating (zero main LLM cost on skipped messages)
 *   - Two-tier security-isolated Preset routing (`companion-owner-private` vs `companion-social`)
 *   - Multi-bubble paced delivery with passive msg_id window tracking & mid-delivery interruption
 *   - Bidirectional DSH Web <-> QQ sync with origin-ID echo loop suppression
 *   - Real Proactive Outbox delivery (③) registered into `psyche-core` via `setOutboxTransport`
 *   - Pre-built sticker/image/voice pipeline ready for Phase 2 (`psyche-core` ①②④)
 */

                                                
import { GroupPeerTracker } from './group-peers.js';
import { groupDecisionTurns, groupHistory } from './group-history.js';
import { SocialTools } from './social-tools.js';
import { ToolLearning } from './tool-learning.js';
import { ToolImages,                       } from './tool-images.js';
import { PublicSearch, searchCommand } from './public-search.js';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { basename } from 'node:path';
import {bindingAudience,                          } from '../state-store.js';
import { resolveDisplayName } from '../room-names.js';
             
              
                      
                          
                                    
                                                                              
import {
  QqOfficialTransport,
  QqQrLoginManager,
                         
                              
} from '../transports/qq-official.js';
             
              
                      
                          
                           
                  
              
                 
                  
                  
                          
                            
                    
                   
                 
                     
import {
  GLOBAL_BRIDGE_SYMBOL,
  PSYCHE_COMPANION_SERVICE_KEY,
  QQ_OFFICIAL_CAPABILITIES,
} from '../types.js';
                                                    
import { AmbientImageCache, buildPromptMedia } from './prompt-media.js';
import { canSendSticker } from '../multimodal.js';
import { DshMediaModels } from './dsh-models.js';
import { MediaModels } from './media-models.js';
import { StickerLibrary, stickerView } from './sticker-library.js';
import { chooseSpeech, synthesize } from './speech.js';

const WORKSPACE_TITLE = 'Companion · IM';
const SOURCE_KIND = 'companion-im';
const ORIGIN_TTL_MS = 15 * 60_000;
const STICKER_DIRECTIVE_RE = /\[(?:sticker|表情)[:：]\s*([^\]\r\n]{1,32})\]/giu;

                                     
                             
                                   
                                             
                          
                                                                                                    
                                                                                                                        
 

                        
                              
                                                 
                                              
                    
                 
                           
 

const MAX_BURST_MS = 30_000;
const MAX_BURST_PARTS = 64;
const MAX_BURST_CHARS = 64 * 1024;

                      
                                
                  
                          
                           
                      
                
 

                             
                     
                   
                    
                           
                       
                                      
                                        
 

                                             
                                           
                                        
                                         
                                
                                       
                                                     
                                         
                                                                
                                     
                                                                                   
                                     
                                                                       
                                
                                                                                                                  
 

function safeGetCtxService(ctx                                , name        )      {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') return ctx.get(name);
  return (ctx                       )[name];
}

function normalizeSessionKey(raw        )         {
  const s = String(raw ?? '').trim();
  return s.startsWith('session-') ? s.slice(8) : s;
}

function extractMessageText(message     )         {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content.trim();
  if (Array.isArray(message.content)) {
    return message.content
      .filter((b     ) => b && b.type === 'text' && typeof b.text === 'string')
      .map((b     ) => b.text)
      .join('\n')
      .trim();
  }
  return '';
}

function messageHasToolCall(message     )          {
  if (!message || !Array.isArray(message.content)) return false;
  return message.content.some((b     ) => b && (b.type === 'tool-call' || b.type === 'tool_use'));
}

function sleepAbortable(ms        , signal              )                {
  if (ms <= 0) {
    if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class CompanionSessionHub {
           config                         ;
           store                       ;
           media                        ;
           sse                 ;
           qrLogin                  ;
           social             ;
           learning              ;
           toolImages            ;
           search              ;
                   liveSearches = new WeakMap                                  ();
                   liveInputs = new WeakMap                                                    ();
           stickers                ;
           dshModels                ;
                   models             ;
          mediaPolicy = new AbortController();

  cancelMediaRequests() {
    this.mediaPolicy.abort();
    this.mediaPolicy = new AbortController();
    this.social.cancelImages();
    this.stickers.cancel();
  }

                   dshCtx                     ;
                   explicitBridge                                   ;
                   qqSdkDeps                    ;
                   transportFactory                                    ;
                   debounceWindowMsOverride         ;
                   pacingScale        ;
                   logger                                                                                               ;

                   transports = new Map                     ();
                   transportCleanup = new Map                    ();
                   pendingBursts = new Map                      ();
  // Also track batches that have left the debounce window but still await a gate or a first send.
                   groupDrafts = new Map                      ();
                   inboundTails = new Map                       ();
                   turnBuffers = new Map                           ();
                   runningSessions = new Set        ();
                   ambientImages = new AmbientImageCache();
                   peerTracker = new GroupPeerTracker();
  // DSH claims one followup per turn. Do not overwrite the running turn's
  // visibility, redirect guard or draft when a later group message arrives.
                   queuedGroupInputs = new Map          
                                                                                                               
    ();
                   activeDeliveries = new Map                                                                               ();
                   imOriginIds = new Map                ();

          attachedBridge                                   = null;
          detachBridgeEvents                      = null;
          detachConnectionProbe                      = null;
          detachOutboxTransport                      = null;
          disposed = false;

  constructor(options                            ) {
    this.config = options.config;
    this.store = options.store;
    this.media = options.media;
    this.sse = options.sse;
    this.dshModels = new DshMediaModels(key => safeGetCtxService(options.dshCtx, key));
    this.models = new MediaModels(options.mediaFetch, this.dshModels);
    this.stickers = new StickerLibrary(this.store, this.media, this.models,
      () => this.sse.publish('stickers_updated', {}));
    this.dshCtx = options.dshCtx;
    this.explicitBridge = options.bridge;
    this.toolImages = new ToolImages({store:this.store,media:this.media,sse:this.sse,
      live:id=>this.transports.get(id),bridge:()=>this.resolveBridge(),turn:sid=>this.turnBuffers.get(sid)?.lastTurn});
    this.learning = new ToolLearning({ store:this.store, bridge:()=>this.resolveBridge(),
      agent:sid=>this.resolveLiveAgent(sid), registry:()=>safeGetCtxService(this.dshCtx,'tools') });
    this.search = new PublicSearch({ store: this.store, learning:this.learning, bridge: () => this.resolveBridge(),
      ownerPreset: this.config.ownerPresetId, socialPreset: this.config.socialPresetId,
      service: name => safeGetCtxService(this.dshCtx, name),
      agent: session => this.resolveLiveAgent(session), live: id => this.transports.get(id) });
    this.social = new SocialTools({ store: this.store, models: this.models, bridge: () => this.resolveBridge(),
      learning: this.learning,
      reply: async (sid, text, messageId, valid) => (await this.deliverAssistantReply(sid,text,
        { source:'tool_reply', deliverToQq:true, passiveReceipt:{messageId,valid} })).status === 'sent',
      agent: session => this.resolveLiveAgent(session), live: id => this.transports.get(id) });
    this.qqSdkDeps = options.qqSdkDeps;
    this.transportFactory = options.transportFactory;
    this.debounceWindowMsOverride = options.debounceWindowMs;
    this.pacingScale = options.pacingScale ?? 1;
    this.logger = options.logger ?? console;

    this.qrLogin = new QqQrLoginManager({
      deps: this.qqSdkDeps,
      onCredentialsReady: async ({ appId, appSecret, userOpenid, botName }) => {
        const existing = this.store.listBots().find((b) => b.platform === 'qq_official' && b.appId === appId);
        const now = new Date().toISOString();
        const record              = existing
          ? {
              ...existing,
              name: botName?.trim() || existing.name,
              appSecret,
              ownerOpenid: existing.ownerOpenid || userOpenid || '',
              enabled: true,
              updatedAt: now,
            }
          : {
              botId: `qq_${appId.slice(-6)}_${randomUUID().slice(0, 4)}`,
              name: botName?.trim() || `QQ 官方机器人 (${appId.slice(-4)})`,
              platform: 'qq_official',
              enabled: true,
              dryRun: false,
              appId,
              appSecret,
              ownerOpenid: userOpenid || '',
              groupPolicy: 'allow_interject',
              markdownEnabled: false,
              allowProactive: true,
              createdAt: now,
              updatedAt: now,
            };
        this.store.upsertBot(record);
        this.sse.publish('bot_status', { bot: this.toPublicBot(record) });
        // Auto-start WebSocket connection immediately after QR onboarding
        void this.startBot(record.botId).catch((err) => {
          this.logger.warn?.('[companion-im] auto-start after QR failed:', err);
        });
        return record;
      },
      onUpdate: (snap) => {
        this.sse.publish('qr_status', snap);
      },
    });

    this.attachBridgeIfReady();
  }

  /** Dynamically resolve `psyche-core` bridge service (Cordis DI or process-global symbol). */
  resolveBridge()                                   {
    if (this.explicitBridge !== undefined) return this.explicitBridge;
    const viaCtx = this.dshCtx?.get?.(PSYCHE_COMPANION_SERVICE_KEY)                                         ;
    if (viaCtx && viaCtx.contractVersion === 1) return viaCtx;
    const viaGlobal = (globalThis                                )[GLOBAL_BRIDGE_SYMBOL]   
                                 
                 ;
    if (viaGlobal && viaGlobal.contractVersion === 1) return viaGlobal;
    return null;
  }

  attachBridgeIfReady()          {
    const bridge = this.resolveBridge();
    if (!bridge) return false;
    if (this.attachedBridge === bridge) return true;

    this.detachBridge();
    this.attachedBridge = bridge;
    this.detachConnectionProbe = bridge.registerImConnectionProbe?.(() =>
      Array.from(this.transports.values()).some(t => t.getStatus().state === 'connected'),
    ) ?? null;

    this.detachBridgeEvents = bridge.subscribeEvents((ev) => {
      if (!ev || typeof ev !== 'object') return;
      const sid = typeof ev.sessionId === 'string' ? ev.sessionId : null;
      this.sse.publish(ev.type || 'companion_event', ev, sid);
    });

    this.detachOutboxTransport = bridge.setOutboxTransport(async receipt => {
      const outcome=await this.deliverProactiveOutbox(receipt);
      // Older bridges cannot persist a dry run. Never tell them it was sent.
      return outcome==='dry_run' && !bridge.supportsOutboxDryRun ? 'channel_ignored' : outcome;
    },{reportsDryRun:true});
    this.logger.info?.(`[companion-im] attached to psyche-core bridge v${bridge.pluginVersion}`);
    return true;
  }

          detachBridge()       {
    this.detachConnectionProbe?.();
    this.detachConnectionProbe = null;
    try {
      this.detachBridgeEvents?.();
    } catch {
      // ignore
    }
    try {
      this.detachOutboxTransport?.();
    } catch {
      // ignore
    }
    this.detachBridgeEvents = null;
    this.detachOutboxTransport = null;
    this.attachedBridge = null;
  }

  async autoStartEnabledBots()                {
    this.attachBridgeIfReady();
    if (!this.store.getSettings().globalEnabled) return;
    for (const bot of this.store.listBots()) {
      if (bot.enabled && bot.appId && bot.appSecret) {
        try {
          await this.startBot(bot.botId);
        } catch (err) {
          this.logger.warn?.(`[companion-im] auto-start bot ${bot.botId} failed:`, err);
        }
      }
    }
  }

  async dispose()                {
    this.disposed = true;
    this.mediaPolicy.abort();
    this.stickers.close();
    this.search.dispose();
    this.learning.dispose();
    this.toolImages.dispose();
    for (const burst of this.pendingBursts.values()) {
      if (burst.timer) clearTimeout(burst.timer);
    }
    this.pendingBursts.clear();
    this.groupDrafts.clear();
    this.inboundTails.clear();
    this.queuedGroupInputs.clear();
    this.ambientImages.clear();
    this.peerTracker.clear();
    for (const delivery of this.activeDeliveries.values()) {
      delivery.controller.abort();
    }
    this.activeDeliveries.clear();
    this.qrLogin.cancel();
    this.detachBridge();
    const stops                  = [];
    for (const [botId, transport] of this.transports) {
      this.transportCleanup.get(botId)?.();
      stops.push(transport.stop().catch(() => undefined));
    }
    this.transports.clear();
    this.transportCleanup.clear();
    await Promise.all(stops);
    this.social.dispose();
    this.sse.dispose();
  }

  // ---------- Bot & Transport Management ----------

  toPublicBot(bot             )                    {
    const { appSecret, ...rest } = bot;
    const transport = this.transports.get(bot.botId);
    const st = transport?.getStatus();
    return {
      ...rest,
      appSecretSet: Boolean(appSecret),
      connectionState: st?.state ?? 'idle',
      lastError: st?.lastError ?? null,
      lastConnectedAt: st?.lastConnectedAt ?? null,
      nonMentionGroupObserved: st?.nonMentionGroupObserved ?? false,
    };
  }

  listPublicBots()                      {
    return this.store.listBots().map((b) => this.toPublicBot(b));
  }

  upsertBot(input   
                   
                  
                              
                      
                     
                   
                       
                         
                                                     
                              
                             
   )                    {
    const existing = input.botId ? this.store.getBot(input.botId) : null;
    const now = new Date().toISOString();
    const botId = existing?.botId ?? (input.botId?.trim() || `qq_${randomUUID().slice(0, 8)}`);
    const next              = {
      botId,
      name: (input.name ?? existing?.name ?? 'QQ 官方机器人').trim() || 'QQ 官方机器人',
      platform: input.platform ?? existing?.platform ?? 'qq_official',
      enabled: input.enabled ?? existing?.enabled ?? true,
      dryRun: input.dryRun ?? existing?.dryRun ?? false,
      appId: (input.appId ?? existing?.appId ?? '').trim(),
      appSecret:
        typeof input.appSecret === 'string' && input.appSecret.trim().length > 0
          ? input.appSecret.trim()
          : existing?.appSecret ?? '',
      ownerOpenid: (input.ownerOpenid ?? existing?.ownerOpenid ?? '').trim(),
      groupPolicy: input.groupPolicy ?? existing?.groupPolicy ?? 'allow_interject',
      markdownEnabled: input.markdownEnabled ?? existing?.markdownEnabled ?? false,
      allowProactive: input.allowProactive ?? existing?.allowProactive ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.store.upsertBot(next);
    const tr = this.transports.get(botId);
    if (tr && tr instanceof QqOfficialTransport) {
      tr.updateConfig(next);
    }
    const pub = this.toPublicBot(next);
    this.sse.publish('bot_status', { bot: pub });
    return pub;
  }

  async deleteBot(botId        )                   {
    await this.stopBot(botId);
    const removed = this.store.deleteBot(botId);
    if (removed) {
      this.sse.publish('bot_status', { deletedBotId: botId });
    }
    return removed;
  }

          ensureTransport(bot             )              {
    const existing = this.transports.get(bot.botId);
    if (existing) {
      if (existing instanceof QqOfficialTransport) existing.updateConfig(bot);
      return existing;
    }
    const transport = this.transportFactory
      ? this.transportFactory(bot)
      : new QqOfficialTransport({
          config: bot,
          media: this.media,
          deps: this.qqSdkDeps,
          aliasLookup: (externalId, room, supplied) => {
            const alias = this.store.resolveAlias(bot.platform, externalId);
            const known = room ? this.store.roomName(bot.botId, room, externalId) : undefined;
            const manual = alias?.note === '自动学习' ? undefined : alias?.nickname;
            return resolveDisplayName(manual, known, supplied ?? alias?.nickname)?.name;
          },
          logger: this.logger,
        });
    const offInbound = transport.onInbound((env, arrivedAtMs) => {
      if (this.disposed || env.botId !== bot.botId || this.transports.get(bot.botId) !== transport) return;
      const consumed = this.social.accept(env);
      if (env.platform === 'qq_official' && env.conversationType === 'group' && env.qqEvent) {
        try {
          const settings = this.store.getSettings();
          const active = this.store.getBot(env.botId);
          const binding = this.store.getBinding(env.botId + ':group:' + env.chatId);
          const bridge = this.resolveBridge();
          if (bridge?.recordGroupInteraction && settings.globalEnabled && !settings.globalDryRun &&
              active?.enabled && !active.dryRun && binding && !binding.dryRun) {
            const event = this.peerTracker.observe(env, binding, consumed);
            if (event) bridge.recordGroupInteraction(event);
          }
        } catch { this.logger.warn?.('[companion-im] skipped group interaction summary'); }
      }
      if (consumed) return;
      const { qqEvent: _transportEvidence, ...message } = env;
      const key = env.botId + ':' + env.conversationType + ':' + env.chatId;
      if (env.directMentioned || env.conversationType === 'direct') this.search.cancel(key);
      const cfg = this.store.getSearchSettings();
      const query = cfg.shortcuts && cfg.mode !== 'off' ? searchCommand(env,cfg) : undefined;
      if (query !== undefined && this.store.getBinding(key)?.searchEnabled) {
        this.liveSearches.set(message, query);
        void this.handleInboundEnvelope(message, { arrivedAtMs, immediate: true });
        return;
      }
      this.stickers.observe(message);
      this.liveInputs.set(message,env);
      void this.handleInboundEnvelope(message, { arrivedAtMs });
    });
    const offStatus = transport.onStatus((status                         ) => {
      const latest = this.store.getBot(bot.botId);
      this.sse.publish('bot_status', {
        status,
        bot: latest ? this.toPublicBot(latest) : null,
      });
    });
    this.transports.set(bot.botId, transport);
    this.transportCleanup.set(bot.botId, () => {
      offInbound();
      offStatus();
    });
    return transport;
  }

  async startBot(botId        )                             {
    const bot = this.store.getBot(botId);
    if (!bot) throw new Error(`找不到机器人 ${botId}`);
    const transport = this.ensureTransport(bot);
    await transport.start();
    const pub = this.toPublicBot(bot);
    this.sse.publish('bot_status', { bot: pub });
    return pub;
  }

  async stopBot(botId        )                                    {
    const transport = this.transports.get(botId);
    if (transport) {
      await transport.stop();
    }
    const bot = this.store.getBot(botId);
    const pub = bot ? this.toPublicBot(bot) : null;
    if (pub) this.sse.publish('bot_status', { bot: pub });
    return pub;
  }

  // ---------- Inbound Pipeline (Debounce -> Preset Routing -> Gate -> DSH Agent) ----------

  async handleInboundEnvelope(
    rawEnvelope                          ,
    opts                                                                                                         = {},
  )                                                                                 {
    if (this.disposed) return { queued: false };
    // A transport may release several buffered messages synchronously. Keep
    // the true arrival time, but wait for the preceding policy (not the LLM)
    // before comparing that arrival to the previous burst's actual deadline.
    const bindingKey = `${rawEnvelope.botId}:${rawEnvelope.conversationType}:${rawEnvelope.chatId}`;
    const now = Date.now();
    const arrival = Number.isFinite(opts.arrivedAtMs) ? Math.min(opts.arrivedAtMs , now) : now;
    while (rawEnvelope.conversationType === 'group') {
      const deciding = this.pendingBursts.get(bindingKey)?.deciding;
      if (!deciding) break;
      await deciding;
      if (this.disposed) return { queued: false };
    }
    this.attachBridgeIfReady();
    const settings = this.store.getSettings();
    if (!settings.globalEnabled && !opts.bypassGlobalToggle) {
      return { queued: false };
    }

    const bot = this.store.getBot(rawEnvelope.botId);
    const alias = rawEnvelope.senderId ? this.store.resolveAlias(rawEnvelope.platform, rawEnvelope.senderId) : undefined;
    const manual = alias?.note === '自动学习' ? undefined : alias;
    // Keep the old account directory useful, without copying a room card,
    // a self-introduction or any owner privilege into another conversation.
    const account = resolveDisplayName(undefined, undefined, rawEnvelope.senderName)?.name;
    if (account && !alias && rawEnvelope.senderId && account !== rawEnvelope.senderId &&
        rawEnvelope.platform !== 'local_im' && !rawEnvelope.isThirdPartyBot && !rawEnvelope.groupCardPresent) {
      this.store.upsertAlias?.({
        key: `${rawEnvelope.platform}:${rawEnvelope.senderId}`, platform: rawEnvelope.platform,
        externalId: rawEnvelope.senderId, nickname: account, note: '自动学习',
        isOwner: false, updatedAt: new Date().toISOString(),
      });
      if (this.store.listAliases) this.sse.publish('aliases_updated', { aliases: this.store.listAliases() });
    }
    const room = rawEnvelope.platform === 'qq_official' && rawEnvelope.conversationType === 'group'
      ? this.store.observeRoomName?.(rawEnvelope) : undefined;
    const identity = resolveDisplayName(manual?.nickname, room, rawEnvelope.senderName ?? alias?.nickname);
    const isOwner = Boolean(rawEnvelope.senderId && (rawEnvelope.isOwner || manual?.isOwner ||
      (bot?.ownerOpenid && (bot.ownerOpenid === '*' || bot.ownerOpenid === rawEnvelope.senderId))));
    const senderName = identity?.name || rawEnvelope.senderId.slice(0, 12) || '未知成员';

    const envelope                           = {
      ...rawEnvelope,
      senderName,
      senderNameSource: identity?.source ?? 'fallback',
      isOwner,
      receivedAtIso: rawEnvelope.receivedAtIso ?? new Date().toISOString(),
    };

    const existingBinding = this.store.getBinding(bindingKey);
    const evidence = this.liveInputs.get(rawEnvelope);
    if (evidence) {
      this.liveInputs.delete(rawEnvelope);
      this.liveInputs.set(envelope, { ...evidence, senderName:envelope.senderName,
        senderNameSource:envelope.senderNameSource,
        conversationTitle:existingBinding?.title, receivedAtIso:envelope.receivedAtIso });
    }
    const query = this.liveSearches.get(rawEnvelope);
    if (query !== undefined) {
      this.liveSearches.delete(rawEnvelope);
      this.liveSearches.set(envelope, query);
    }
    const redirect = envelope.conversationType === 'group' && envelope.peerMentionOnly &&
      envelope.mentionsOtherOnly && !envelope.directMentioned && !!envelope.senderId && !envelope.isThirdPartyBot;
    if (redirect) {
      for (const draft of this.groupDrafts?.get(bindingKey) ?? []) {
        if (draft.canRedirect && draft.sender === envelope.senderId && !draft.sent && Date.now() - draft.started <= 10_000) {
          draft.redirected = true;
        }
      }
    }

    // Keep the latest passive window separate from any reply already in flight.
    if (existingBinding) {
      const patch                                               = {
        lastMessageAt: envelope.receivedAtIso ?? new Date().toISOString(),
      };
      if (envelope.messageId) {
        Object.assign(patch, {
          lastPassiveMsgId: envelope.messageId,
          lastPassiveMsgAt: Date.now(),
          lastPassiveUsedCount: 0,
        });
      }
      if (envelope.conversationType === 'group' && !envelope.directMentioned && !existingBinding.nonMentionObserved) {
        Object.assign(patch, { nonMentionObserved: true });
      }
      const updated = this.store.updateBinding(bindingKey, patch);
      if (updated) this.sse.publish('binding_updated', { binding: updated }, updated.sessionId);

      const active = this.activeDeliveries.get(existingBinding.sessionId);
      if (active && !redirect) {
        const addressed = envelope.directMentioned ||
          (!!envelope.replyToMessageId && active.receipts.includes(envelope.replyToMessageId));
        // The room is shared. A bystander's conversation must not cut another
        // speaker's reply in half. Explicit quiet requests also abort at the gate.
        if (envelope.conversationType !== 'group' || !active.speaker ||
            active.speaker === envelope.senderId || addressed) {
          active.controller.abort();
        }
      }
    }

    // Only contiguous fragments from the same identifiable speaker can share a prompt.
    // A switch ends the run, including A/B/A, commands and policy-skipped messages.
    const pending = this.pendingBursts.get(bindingKey);
    if (pending) {
      const first = pending.envelopes[0];
      const quote = pending.envelopes.find(e => e.replyToMessageId)?.replyToMessageId;
      if ((pending.dueAt !== undefined && arrival >= pending.dueAt) ||
          !envelope.senderId?.trim() || first.senderId !== envelope.senderId ||
          first.platform !== envelope.platform || first.isOwner !== envelope.isOwner ||
          Boolean(first.isThirdPartyBot) !== Boolean(envelope.isThirdPartyBot) ||
        (envelope.replyToMessageId && quote !== envelope.replyToMessageId) ||
        (!!(envelope.attachments?.length || envelope.replyImages?.length) &&
          (!!quote || pending.envelopes.some(e=>e.attachments?.length || e.replyImages?.length))) ||
          opts.immediate || envelope.text.startsWith('/') || envelope.mentionsOtherOnly ||
          (bot?.groupPolicy === 'mention_only' && !envelope.directMentioned)) {
        const redirected = redirect && first.senderId === envelope.senderId &&
          this.canRedirect(pending.envelopes);
        this.flushBurst(pending, redirected ? 'mentioned_other_member' : undefined);
      }
    }

    // Group policy check when bot restricts group replies to @mentions only,
    // or when sender explicitly @-mentioned another group member (not the bot)
    if (
      envelope.conversationType === 'group' &&
      !envelope.directMentioned &&
      (bot?.groupPolicy === 'mention_only' || envelope.mentionsOtherOnly)
    ) {
      const reason = envelope.mentionsOtherOnly ? 'mentioned_other_member' : 'group_mention_only_policy';
      const skipped = await this.enqueueBurst(bindingKey, [envelope], reason);
      return { queued: false, entry: skipped };
    }

    const group = envelope.conversationType === 'group';
    const lastHasImage = !!envelope.replyImages?.length || !!envelope.attachments?.some(a => a.kind === 'image');
    const debounceMs = opts.immediate
      ? 0
      : this.debounceWindowMsOverride !== undefined
        ? this.debounceWindowMsOverride
        : envelope.text.startsWith('/')
          ? 0
          : group && lastHasImage && !envelope.text.trim() ? 1850 : 650;

    if (debounceMs <= 0) {
      const entry = await this.enqueueBurst(bindingKey, [envelope]);
      return { queued: true, entry };
    }

    let burst = this.pendingBursts.get(bindingKey);
    if (!burst) {
      burst = {
        bindingKey,
        envelopes: [],
        timer: null,
        startedAt: arrival,
      };
      this.pendingBursts.set(bindingKey, burst);
    }
    burst.envelopes.push(envelope);
    if (burst.timer) clearTimeout(burst.timer);

    const totalMergedChars = burst.envelopes.reduce((acc, e) => acc + e.text.length, burst.envelopes.length - 1);
    const elapsed = Math.max(0, arrival - burst.startedAt);
    const full = totalMergedChars >= MAX_BURST_CHARS || burst.envelopes.length >= MAX_BURST_PARTS || elapsed >= MAX_BURST_MS;
    let waitMs = full || totalMergedChars >= 1200 ? 0 : Math.max(0, Math.min(2200 - elapsed, debounceMs));
    const bridge = this.resolveBridge();
    if (!full && bridge?.debounceDelay && this.debounceWindowMsOverride === undefined) {
      const parts = burst.envelopes.map(item => item.text);
      const pendingPolicy = Promise.withResolvers      ();
      burst.deciding = pendingPolicy.promise;
      let deadline                                           ;
      try {
        // Core normally evaluates a local rule. A stalled adapter must not
        // leave a timerless pending burst or permanently hold its caller.
        const delay = await Promise.race([
          bridge.debounceDelay({ group, parts, elapsedMs: elapsed, lastHasImage,
            directMentioned: burst.envelopes.some(item => item.directMentioned) }),
          new Promise        (resolve => { deadline = setTimeout(() => resolve(waitMs), 150); }),
        ]);
        if (Number.isFinite(delay)) waitMs = Math.min(MAX_BURST_MS - elapsed, Math.max(0, delay));
      } catch { /* An older Core may lack the policy. Use the local timer. */ }
      finally {
        if (deadline !== undefined) clearTimeout(deadline);
        if (burst.deciding === pendingPolicy.promise) burst.deciding = undefined;
        pendingPolicy.resolve();
      }
      if (this.pendingBursts.get(bindingKey) !== burst || burst.envelopes.length !== parts.length) return {queued: true};
    }

    if (waitMs <= 0) {
      this.pendingBursts.delete(bindingKey);
      const entry = await this.enqueueBurst(bindingKey, burst.envelopes);
      return { queued: true, entry };
    }

    const scheduled = burst;
    // Give captions that arrived during the download a chance to join in
    // this event-loop turn, even if the image already used up its delay.
    burst.dueAt = arrival + waitMs;
    burst.timer = setTimeout(() => this.flushBurst(scheduled), Math.max(0, burst.dueAt - Date.now()));
    return { queued: true };
  }

          canRedirect(parts                                     ) {
    return parts.every(e => e.conversationType === 'group' && e.senderId && !e.directMentioned &&
      !e.replyToMessageId && !e.replyImages?.length && !e.attachments?.length && !e.isThirdPartyBot &&
      !e.text.startsWith('/'));
  }

          flushBurst(burst              , reason         )       {
    if (this.pendingBursts.get(burst.bindingKey) !== burst) return;
    if (burst.timer) clearTimeout(burst.timer);
    this.pendingBursts.delete(burst.bindingKey);
    void this.enqueueBurst(burst.bindingKey, burst.envelopes, reason);
  }

          enqueueBurst(key        , envelopes                                     , skipReason         )                                  {
    let draft                        ;
    if (!skipReason && envelopes[0].conversationType === 'group') {
      const started = Date.now();
      draft = { sender: envelopes[0].senderId, started, redirected: false, sent: false, canRedirect:this.canRedirect(envelopes) };
      const recent = (this.groupDrafts?.get(key) ?? []).filter(d => started - d.started <= 10_000 && !d.sent && !d.redirected);
      this.groupDrafts?.set(key, [...recent.slice(-31), draft]);
      if (this.groupDrafts?.size > 512) this.groupDrafts.delete(this.groupDrafts.keys().next().value );
    }
    // Serialise gate and submission per chat so a slower gate cannot reorder two speakers.
    const result = (this.inboundTails.get(key) ?? Promise.resolve())
      .then(async () => {
        if (this.disposed) return null;
        if (!skipReason && !draft?.redirected) return this.processInboundBurst(key, envelopes, draft);
        const binding = this.store.getBinding(key) ?? await this.ensureBindingForEnvelope(envelopes[0]);
        return this.recordInboundTimeline(binding, this.mergeBurst(envelopes), 'skipped', skipReason ?? 'mentioned_other_member');
      });
    const tail = result.then(() => {}, () => {
      this.logger.warn?.('[companion-im] inbound burst submission failed');
    });
    this.inboundTails.set(key, tail);
    void tail.then(() => {
      if (this.inboundTails.get(key) === tail) this.inboundTails.delete(key);
    });
    return result;
  }

          mergeBurst(envelopes                                     )                           {
    if (envelopes.length === 1) return envelopes[0];
    const last = envelopes[envelopes.length - 1];
    const mergedText = envelopes
      .map((e) => e.text.trim())
      .filter(Boolean)
      .join('\n');
    const mergedAttachments = envelopes.flatMap((e) => e.attachments ?? []);
    const reply = envelopes.findLast((e) => e.replyToMessageId || e.replyImages?.length);
    return {
      ...last,
      messageIndex: undefined, // merged bursts no longer represent a single referenceable QQ message
      replyToMessageId: reply?.replyToMessageId,
      replyToText: reply?.replyToText ?? last.replyToText,
      replyImages: reply?.replyImages,
      text: mergedText,
      directMentioned: envelopes.some((e) => e.directMentioned),
      isOwner: last.isOwner,
      attachments: mergedAttachments.length > 0 ? mergedAttachments : undefined,
    };
  }

          async processInboundBurst(
    bindingKey        ,
    envelopes                                     ,
    draft             ,
  )                                  {
    if (this.disposed || envelopes.length === 0) return null;
    const merged = this.mergeBurst(envelopes);
    const binding = await this.ensureBindingForEnvelope(merged);
    const sessionId = binding.sessionId;
    const bridge = this.resolveBridge();

    let shouldEnter = true;
    let admittedForTools = false;
    let ambientFocus                          ;
    let skipReason                = null;
    if (bridge) {
      bridge.ensureImScopeBound(sessionId, merged);
      const group = merged.conversationType === 'group';
      const history = this.store.getTimeline(sessionId, group ? 40 : 8).filter(t => t.source !== 'public_search' && t.source !== 'tool_reply');
      const at = merged.receivedAtIso ? Date.parse(merged.receivedAtIso) : Date.now();
      const recentTurns = group ? groupDecisionTurns(history, sessionId, binding.bindingKey, merged.senderId, at)
        : history.slice(-8)
        .filter((e) => e.direction !== 'system' && (e.direction !== 'outbound' || e.status==='sent') && e.text.trim().length > 0)
        .map((e) => `${e.direction === 'outbound' ? 'assistant' : e.senderName}: ${e.text.slice(0, 140)}`);
      try {
        const bot = this.store.getBot(merged.botId);
        const canAskGroupTerm = merged.platform === 'qq_official' && merged.conversationType === 'group' &&
          bot?.groupPolicy === 'allow_interject' && binding.syncEnabled && !bot.dryRun &&
          !binding.dryRun && !this.store.getSettings().globalDryRun;
        const gate = await bridge.evaluateInbound({
          sessionId,
          envelope: { ...merged, canAskGroupTerm },
          recentTurns,
          ...(group && { groupHistory: groupHistory(history, sessionId, binding.bindingKey, merged.senderId, at) }),
          nowIso: merged.receivedAtIso,
        });
        shouldEnter = gate.shouldEnter;
        admittedForTools = gate.fieldType === (group ? 'public_group' : 'private_dm');
        if (group && !gate.directMentioned && !merged.directMentioned && !merged.replyToMessageId) {
          ambientFocus = gate.ambientFocus;
        }
        skipReason = gate.skipReason;
        if (!shouldEnter && (skipReason === 'fast_gate:group_explicit_refusal_cooldown' ||
            skipReason === 'fast_gate:group_quiet_active')) {
          const active = this.turnBuffers.get(sessionId)?.draft;
          if (active && !active.sent) active.muted = true;
          for (const pending of this.queuedGroupInputs.values()) {
            if (pending.sessionId === sessionId && pending.draft) pending.draft.muted = true;
          }
          this.activeDeliveries.get(sessionId)?.controller.abort();
          this.search.cancel(bindingKey);
        }
      } catch (err) {
        // An exception is not evidence that an unsolicited reply was invited.
        if (group && (!merged.directMentioned || merged.isThirdPartyBot)) {
          shouldEnter = false;
          skipReason = 'group_decision_unavailable';
        }
        this.logger.warn?.('[companion-im] bridge.evaluateInbound failed, enter=' + shouldEnter, err);
      }
    }

    if (draft?.redirected) return this.recordInboundTimeline(binding, merged, 'skipped', 'mentioned_other_member');
    if (!shouldEnter) {
      return this.recordInboundTimeline(binding, merged, 'skipped', skipReason ?? 'gated_silent');
    }

    const query = this.liveSearches.get(merged);
    if (query !== undefined) {
      this.liveSearches.delete(merged);
      if (!admittedForTools) return this.recordInboundTimeline(binding, merged, 'skipped', 'search_gate_unavailable');
      const entry = this.recordInboundTimeline(binding, merged, 'sent', null);
      // Avoid holding the room's decision queue while waiting for a network request.
      void this.search.request(merged, binding, query, (text, valid) =>
        this.deliverAssistantReply(sessionId, text, { source: 'public_search', draft,
          passiveReceipt: { messageId: merged.messageId , valid } }))
        .catch(() => this.logger.warn?.('[companion-im] public search unavailable'));
      return entry;
    }
    const entry = this.recordInboundTimeline(binding, merged, 'sent', null);
    // The latest live fragment is the only permitted source of search terms.
    const liveToolInput = admittedForTools ? this.liveInputs.get(envelopes[envelopes.length-1]) : undefined;
    await this.submitInboundToDsh(binding, merged, { deliverToQq: binding.syncEnabled, draft, ambientFocus, liveToolInput,
      singleInput:envelopes.length===1 });
    return entry;
  }

          recordInboundTimeline(
    binding                 ,
    envelope                          ,
    status                           ,
    skipReason               ,
  )                  {
    const bubbles                   = [];
    if (envelope.text.trim()) {
      bubbles.push({ kind: 'text', text: envelope.text.trim(), delivered: true });
    }
    for (const att of envelope.attachments ?? []) {
      const assetUrl = att.localPath
        ? `/api/companion-im/assets/media/${encodeURIComponent(basename(att.localPath))}`
        : att.kind === 'image' ? undefined : att.url;
      bubbles.push({
        kind: att.kind === 'image' ? 'image' : att.kind === 'audio' ? 'voice' : 'file',
        text: att.asrText,
        assetUrl,
        fileName: att.fileName,
        mimeType: att.mimeType,
        delivered: true,
      });
    }
    if (bubbles.length === 0) {
      bubbles.push({ kind: 'text', text: '[空消息]', delivered: true });
    }

    const entry                  = {
      id: `tl_${randomUUID().slice(0, 12)}`,
      sessionId: binding.sessionId,
      bindingKey: binding.bindingKey,
      direction: 'inbound',
      messageIndex: envelope.messageIndex,
      source: envelope.platform === 'onebot_v11' ? 'onebot_v11' : envelope.platform === 'local_im' ? 'local_debug' : 'qq_official',
      senderId: envelope.senderId,
      senderName: envelope.senderName || envelope.senderId,
      senderNameSource: envelope.senderNameSource,
      groupCardPresent: envelope.groupCardPresent,
      isThirdPartyBot: envelope.isThirdPartyBot,
      addressedElsewhere: !!envelope.mentionsOtherOnly || (!!envelope.replyToMessageId && !envelope.directMentioned),
      conversationType: envelope.conversationType,
      directMentioned: envelope.directMentioned,
      text: envelope.text,
      bubbles,
      status,
      skipReason,
      createdAt: envelope.receivedAtIso ?? new Date().toISOString(),
    };
    this.store.appendTimeline(entry);
    this.sse.publish('timeline_entry', { entry, binding }, binding.sessionId);
    return entry;
  }

  // ---------- Workspace, Session & Security-Isolated Preset Management ----------

          presetForEnvelope(envelope                          )         {
    if (envelope.conversationType === 'direct' && envelope.isOwner) {
      return this.config.ownerPresetId;
    }
    return this.config.socialPresetId;
  }

          defaultBindingTitle(envelope                          )         {
    if (envelope.conversationTitle?.trim()) return envelope.conversationTitle.trim();
    if (envelope.conversationType === 'group') {
      return `QQ 群 · ${envelope.chatId.slice(0, 12)}`;
    }
    const who = envelope.senderName || envelope.senderId.slice(0, 12);
    return envelope.isOwner ? `QQ · 主人(${who})` : `QQ 私聊 · ${who}`;
  }

          async ensureWorkspace()                                               {
    const reg = safeGetCtxService(this.dshCtx, 'workspaceRegistry');
    if (!reg) return null;
    mkdirSync(this.config.workspaceDir, { recursive: true });
    const norm = (p        ) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
    const list = typeof reg.list === 'function' ? reg.list() : [];
    const found = list.find((w     ) => norm(w.path) === norm(this.config.workspaceDir));
    if (found) return found;
    return await reg.create(this.config.workspaceDir, WORKSPACE_TITLE);
  }

          async resolveLiveAgent(sessionId        )                      {
    const agentsSvc = safeGetCtxService(this.dshCtx, 'agents');
    const direct = agentsSvc?.get?.(sessionId) ?? agentsSvc?.get?.(`session-${sessionId}`);
    if (direct) return direct;
    const ctrl = safeGetCtxService(this.dshCtx, 'sessionController');
    if (ctrl && typeof ctrl.resolveAgent === 'function') {
      try {
        const res = await ctrl.resolveAgent(sessionId);
        if (res?.agent) return res.agent;
      } catch {
        return null;
      }
    }
    return null;
  }

  async ensureBindingForEnvelope(envelope                          )                           {
    const bindingKey = `${envelope.botId}:${envelope.conversationType}:${envelope.chatId}`;
    const desiredPreset = this.presetForEnvelope(envelope);
    const existing = this.store.getBinding(bindingKey);

    if (existing && existing.presetId === desiredPreset) {
      // Unarchive if archived in workspaceRegistry
      const reg = safeGetCtxService(this.dshCtx, 'workspaceRegistry');
      if (reg && Array.isArray(reg.archivedSessionIds) && reg.archivedSessionIds.includes(existing.sessionId)) {
        try {
          await reg.unarchiveSession?.(existing.sessionId);
        } catch {
          // ignore
        }
      }
      return existing;
    }

    const title = this.defaultBindingTitle(envelope);
    let sessionId = existing?.sessionId ?? '';
    const ctrl = this.dshCtx?.get?.('sessionController');
    const ws = await this.ensureWorkspace();

    if (ctrl && typeof ctrl.create === 'function' && ws) {
      const created = await ctrl.create({
        workspaceId: ws.id,
        agentPreset: desiredPreset,
      });
      sessionId = String(created.sessionId ?? created.id);
      try {
        await ctrl.rename?.({ sessionId, title });
      } catch {
        // ignore rename error
      }
    } else if (!sessionId) {
      sessionId = `im-${randomUUID().slice(0, 12)}`;
    }

    const bot = this.store.getBot(envelope.botId);
    const settings = this.store.getSettings();
    const record                  = {
      bindingKey,
      botId: envelope.botId,
      platform: envelope.platform,
      conversationType: envelope.conversationType,
      chatId: envelope.chatId,
      sessionId,
      title,
      syncEnabled: existing?.syncEnabled ?? settings.defaultSyncDshToQq,
      dryRun: existing?.dryRun ?? bot?.dryRun ?? settings.globalDryRun,
      presetId: desiredPreset,
      nonMentionObserved: existing?.nonMentionObserved ?? (envelope.conversationType === 'group' && !envelope.directMentioned),
      lastPassiveMsgId: envelope.messageId ?? existing?.lastPassiveMsgId ?? null,
      lastPassiveMsgAt: envelope.messageId ? Date.now() : existing?.lastPassiveMsgAt ?? null,
      lastPassiveUsedCount: envelope.messageId ? 0 : existing?.lastPassiveUsedCount ?? 0,
      lastMessageAt: envelope.receivedAtIso ?? new Date().toISOString(),
      unreadCount: existing?.unreadCount ?? 0,
    };
    this.store.upsertBinding(record);
    this.sse.publish('binding_updated', { binding: record }, record.sessionId);
    return record;
  }

  bindExistingSession(params   
                               
                           
                                                  
                            
                            
                                   
                              
   )                  {
    const bot = this.store.getBot(params.botId);
    if (!bot) throw new Error(`找不到机器人 ${params.botId}`);
    const bindingKey = `${params.botId}:${params.conversationType}:${params.chatId}`;
    const existing = this.store.getBinding(bindingKey);
    const settings = this.store.getSettings();
    const record                  = {
      bindingKey,
      botId: params.botId,
      platform: bot.platform,
      conversationType: params.conversationType,
      chatId: params.chatId,
      sessionId: params.sessionId,
      title: params.title?.trim() || existing?.title || `${params.conversationType === 'group' ? 'QQ 群' : 'QQ 私聊'} · ${params.chatId.slice(0, 12)}`,
      syncEnabled: params.syncEnabled ?? existing?.syncEnabled ?? settings.defaultSyncDshToQq,
      dryRun: params.dryRun ?? existing?.dryRun ?? bot.dryRun ?? settings.globalDryRun,
      presetId: existing?.presetId ?? this.config.socialPresetId,
      nonMentionObserved: existing?.nonMentionObserved ?? false,
      lastPassiveMsgId: existing?.lastPassiveMsgId ?? null,
      lastPassiveMsgAt: existing?.lastPassiveMsgAt ?? null,
      lastPassiveUsedCount: existing?.lastPassiveUsedCount ?? 0,
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    };
    this.store.upsertBinding(record);
    this.sse.publish('binding_updated', { binding: record }, record.sessionId);
    return record;
  }

          pruneImOrigins()       {
    const now = Date.now();
    for (const [id, exp] of this.imOriginIds) {
      if (exp <= now) {
        this.imOriginIds.delete(id);
        this.queuedGroupInputs.delete(id);
        this.search.discard(id);
        this.learning.discard(id);
        this.toolImages.discard(id);
      }
    }
  }

  async renameBinding(bindingKey        , title        )                                  {
    const clean = title.trim();
    if (!clean) return null;
    const updated = this.store.updateBinding(bindingKey, { title: clean });
    if (!updated) return null;
    const ctrl = safeGetCtxService(this.dshCtx, 'sessionController');
    if (ctrl && typeof ctrl.rename === 'function') {
      try {
        await ctrl.rename({ sessionId: updated.sessionId, title: clean });
      } catch {
        // Ignore rename failure if session is not live
      }
    }
    this.sse.publish('binding_updated', { binding: updated }, updated.sessionId);
    return updated;
  }

          async buildDshPromptBlocks(
    binding                 ,
    envelope                          ,
    ambientFocus               ,
  )                                                                                      {
    const parts           = [];
    parts.push(
      `<dsh_im_source>${JSON.stringify({
        channel: envelope.platform,
        conversationType: envelope.conversationType,
        chatId: envelope.chatId,
        botId: envelope.botId,
        messageId: envelope.messageId,
        senderId: envelope.senderId,
        senderName: envelope.senderName || envelope.senderId,
        conversationTitle: binding.title,
        isOwner: Boolean(envelope.isOwner),
        directMentioned: Boolean(envelope.directMentioned),
        isThirdPartyBot: Boolean(envelope.isThirdPartyBot),
        sentAt: envelope.receivedAtIso,
        stickerHint: this.stickers.hint(envelope.conversationType),
      })}</dsh_im_source>`,
    );
    const media = await buildPromptMedia({
      binding, ambientFocus,
      envelope,
      history: envelope.conversationType === 'group' || envelope.replyToMessageId
        ? this.store.getTimeline(binding.sessionId, 40).filter(t => t.source !== 'public_search' && t.source !== 'tool_reply')
        : [],
      mediaDir: this.store.mediaDir,
      service: safeGetCtxService(this.dshCtx, 'attachments'),
      cache: this.ambientImages,
      warn: (message) => this.logger.warn?.(message),
    });
    if (media.context) parts.push(media.context);
    if (media.reply) parts.push(`<dsh_im_reply_to>${media.reply}</dsh_im_reply_to>`);
    if (envelope.text.trim()) parts.push(envelope.text.trim());
    parts.push(...media.notes);
    const content = [{ type: 'text'         , text: parts.join('\n') }, ...media.blocks];
    return content;
  }

  async resetBindingSession(bindingKey        )                                  {
    const existing = this.store.getBinding(bindingKey);
    if (!existing) return null;
    const ctrl = safeGetCtxService(this.dshCtx, 'sessionController');
    const ws = await this.ensureWorkspace();
    let newSessionId = `im-${randomUUID().slice(0, 12)}`;
    if (ctrl && typeof ctrl.create === 'function' && ws) {
      const created = await ctrl.create({
        workspaceId: ws.id,
        agentPreset: existing.presetId,
      });
      newSessionId = String(created.sessionId ?? created.id);
      try {
        await ctrl.rename?.({ sessionId: newSessionId, title: existing.title });
      } catch {
        // ignore rename error
      }
    }
    this.runningSessions.delete(existing.sessionId);
    this.ambientImages.clear();
    for (const [id, queued] of this.queuedGroupInputs) {
      if (queued.sessionId === existing.sessionId) this.queuedGroupInputs.delete(id);
    }
    this.turnBuffers.delete(existing.sessionId);
    this.search.cancel(existing.bindingKey);
    this.activeDeliveries.get(existing.sessionId)?.controller.abort();

    const updated = this.store.updateBinding(bindingKey, {
      sessionId: newSessionId,
      lastMessageAt: new Date().toISOString(),
    });
    if (updated) {
      const bridge = this.resolveBridge();
      if (bridge) {
        try {
          bridge.ensureImScopeBound(newSessionId, {
            platform: updated.platform,
            botId: updated.botId,
            chatId: updated.chatId,
            conversationType: updated.conversationType,
            senderId: updated.chatId,
            conversationTitle: updated.title,
            text: '',
            directMentioned: true,
          });
          bridge.noteSessionReset?.(newSessionId);
        } catch {
          // ignore bridge bind error
        }
      }
      this.sse.publish('binding_updated', { binding: updated }, updated.sessionId);
      this.logger.info?.(
        `[companion-im] reset binding ${bindingKey} -> new DSH session ${newSessionId}`,
      );
    }
    return updated;
  }

          async submitInboundToDsh(
    binding                 ,
    envelope                          ,
    opts                                                                                                     
                                                                                         ,
  )                   {
    let activeBinding = binding;
    let agent = await this.resolveLiveAgent(activeBinding.sessionId);
    if ((!agent || typeof agent.followup !== 'function') && this.store.getBinding(activeBinding.bindingKey)) {
      this.logger.warn?.(
        `[companion-im] session ${activeBinding.sessionId} unrecoverable; auto-recreating fresh DSH session for ${activeBinding.bindingKey}`,
      );
      const recreated = await this.resetBindingSession(activeBinding.bindingKey);
      if (recreated) {
        activeBinding = recreated;
        agent = await this.resolveLiveAgent(activeBinding.sessionId);
      }
    }
    if (!agent || typeof agent.followup !== 'function') {
      this.logger.warn?.(`[companion-im] no live DSH agent for session ${activeBinding.sessionId}`);
      return false;
    }

    if (opts.draft?.redirected) return false;
    const msgId = `cim_${randomUUID()}`;
    this.pruneImOrigins();
    this.imOriginIds.set(msgId, Date.now() + ORIGIN_TTL_MS);

    const content = await this.buildDshPromptBlocks(activeBinding, envelope, opts.ambientFocus);
    if (opts.draft?.redirected) return false;
    const message = {
      id: msgId,
      role: 'user',
      content,
      source: {
        kind: SOURCE_KIND,
        platform: envelope.platform,
        conversationType: envelope.conversationType,
        senderId: envelope.senderId,
        messageId: envelope.messageId,
        chatId: envelope.chatId,
        botId: envelope.botId,
        directMentioned: !!envelope.directMentioned,
        isOwner: Boolean(envelope.isOwner),
      },
    };

    const sid = activeBinding.sessionId;
    const isBusy = this.runningSessions.has(sid);
    // Only a continuation from the same person may join a live group turn.
    // Reserve the input synchronously so a competing skip cannot conclude
    // until DSH has claimed the text. Older bridges take the safe queue path.
    const bridge = envelope.conversationType === 'group' ? this.resolveBridge() : null;
    const guarded = !!bridge?.consumeSilence;
    const buf = this.turnBuffers.get(sid);
    const joining = guarded && isBusy && envelope.platform === 'qq_official' &&
      !envelope.directMentioned && !envelope.replyToMessageId && !envelope.isThirdPartyBot &&
      !envelope.attachments?.length && !envelope.replyImages?.length &&
      buf?.draft?.sender === envelope.senderId && !buf.draft.muted && !buf.draft.redirected &&
      buf.deliverToQqOverride === opts.deliverToQq && typeof agent.steer === 'function' &&
      !Array.from(this.queuedGroupInputs.values()).some(item => item.sessionId === sid) &&
      !!bridge.releaseGroupInput && bridge.tryJoinGroupTurn?.(sid, buf.lastTurn, envelope.chatId, envelope.senderId, msgId);
    const context = {
      draft: opts.draft, deliverToQqOverride: opts.deliverToQq,
      lastSource: envelope.platform === 'local_im' ? 'local_debug'          : 'qq_official'         ,
    };
    if (guarded) this.queuedGroupInputs.set(msgId, { sessionId: sid, ...context });
    if (!guarded || !isBusy) Object.assign(this.getOrCreateTurnBuffer(sid), context);
    this.runningSessions.add(sid);
    try {
      if (opts.liveToolInput && activeBinding.sessionId === binding.sessionId && opts.deliverToQq) {
        this.toolImages.prepare(msgId,activeBinding,agent,opts.liveToolInput,opts.singleInput===true,
          () => !this.disposed && !opts.draft?.redirected && !opts.draft?.muted,
          () => { if (opts.draft) opts.draft.sent=true; });
        this.learning.prepare(msgId,activeBinding,agent,
          () => !this.disposed && !opts.draft?.redirected && !opts.draft?.muted);
        this.search.prepare(msgId,activeBinding,opts.liveToolInput,agent,
          () => !this.disposed && !opts.draft?.redirected && !opts.draft?.muted);
      }
      if (isBusy && (!guarded || joining) && typeof agent.steer === 'function') await agent.steer(message);
      else await agent.followup(message);
    } catch (err) {
      if (joining) bridge?.releaseGroupInput?.(sid, msgId);
      this.queuedGroupInputs.delete(msgId);
      this.imOriginIds.delete(msgId);
      this.search.discard(msgId);
      this.learning.discard(msgId);
      this.toolImages.discard(msgId);
      if (!isBusy) this.runningSessions.delete(sid);
      throw err;
    }
    return true;
  }

          getOrCreateTurnBuffer(sessionId        )                    {
    let buf = this.turnBuffers.get(sessionId);
    if (!buf) {
      buf = {
        lastTurn: -1,
        finalText: '',
        fallbackToolText: '',
        sawToolCall: false,
        deliverToQqOverride: null,
        lastSource: 'dsh_web',
      };
      this.turnBuffers.set(sessionId, buf);
    }
    return buf;
  }

  // ---------- DSH `session/event` Listener (Bidirectional Sync + Echo Prevention) ----------

  onSessionEvent(session                                   , event     )       {
    if (this.disposed || !event || typeof event !== 'object') return;
    const rawSessionId = typeof session === 'string' ? session : String(session?.id ?? '');
    if (!rawSessionId) return;

    const binding =
      this.store.getBindingBySessionId(rawSessionId) ??
      this.store.getBindingBySessionId(normalizeSessionKey(rawSessionId));
    const sid = binding?.sessionId ?? rawSessionId;

    if (event.type === 'session/disposed') this.toolImages.finish(sid);
    if (event.type === 'turn/start') {
      this.toolImages.finish(sid);
      this.search.finish(sid);
      this.learning.finish(sid);
      // A queued turn can fail before its first assistant message. Do not
      // let the previous turn number swallow its completion/error event.
      const buf = this.turnBuffers.get(sid);
      const turn = Number(event.data?.turn);
      if (buf && Number.isSafeInteger(turn) && turn > buf.lastTurn) {
        buf.lastTurn = turn;
        buf.finalText = '';
        buf.fallbackToolText = '';
        buf.sawToolCall = false;
      }
      return;
    }

    if (event.type === 'user/message') {
      const d = event.data ?? {};
      const msgId = String(d.id ?? d.message?.id ?? '');
      const srcKind = d.source?.kind ?? d.message?.source?.kind;
      // DSH emits runtime/time context as user/message after the original
      // input. Such messages cannot grant, replace or revoke a QQ turn.
      if (srcKind === 'runtime-context' || srcKind === 'time-context' || srcKind === 'plugin:dsh-companion-lab') return;
      this.search.claim(sid,msgId);
      this.learning.claim(sid,msgId);
      this.toolImages.claim(sid,msgId);
      if (srcKind === SOURCE_KIND || (msgId && this.imOriginIds.has(msgId))) {
        const queued = this.queuedGroupInputs.get(msgId);
        if (queued?.sessionId === sid) {
          this.queuedGroupInputs.delete(msgId);
          this.resolveBridge()?.releaseGroupInput?.(sid, msgId);
          const buf = this.getOrCreateTurnBuffer(sid);
          buf.draft = queued.draft;
          buf.deliverToQqOverride = queued.deliverToQqOverride;
          buf.lastSource = queued.lastSource;
          this.runningSessions.add(sid);
        }
        return; // Prevent echo loop for IM-originated user turns
      }
      const userText = extractMessageText(d.message);
      if (!userText) return;
      const turnBuf = this.getOrCreateTurnBuffer(sid);
      turnBuf.deliverToQqOverride = binding ? binding.syncEnabled : false;
      turnBuf.lastSource = 'dsh_web';
      turnBuf.draft = undefined;
      this.runningSessions.add(sid);

      const entry                  = {
        id: `tl_${randomUUID().slice(0, 12)}`,
        sessionId: sid,
        bindingKey: binding?.bindingKey ?? null,
        direction: 'inbound',
        source: 'dsh_web',
        senderId: 'dsh-web-user',
        senderName: '主人 (DSH 窗口)',
        conversationType: binding?.conversationType ?? 'direct',
        directMentioned: true,
        text: userText,
        bubbles: [{ kind: 'text', text: userText, delivered: true }],
        status: 'sent',
        createdAt: new Date().toISOString(),
      };
      this.store.appendTimeline(entry);
      this.sse.publish('timeline_entry', { entry, binding }, sid);
      return;
    }

    if (event.type === 'assistant/message') {
      const d = event.data ?? {};
      if (d.interrupted) return;
      const turn = Number.isFinite(Number(d.turn)) ? Number(d.turn) : 0;
      const buf = this.getOrCreateTurnBuffer(sid);
      if (buf.lastTurn !== turn) {
        buf.lastTurn = turn;
        buf.finalText = '';
        buf.fallbackToolText = '';
        buf.sawToolCall = false;
      }
      const text = extractMessageText(d.message);
      const hasTool = messageHasToolCall(d.message);
      if (hasTool) {
        buf.sawToolCall = true;
        if (text) buf.fallbackToolText = text;
      } else {
        buf.finalText = text;
      }
      return;
    }

    if (event.type === 'turn/end') {
      const d = event.data ?? {};
      const buf = this.turnBuffers.get(sid);
      if (buf && buf.lastTurn >= 0 && d.turn != null && Number(d.turn) !== buf.lastTurn) return;
      this.runningSessions.delete(sid);
      const completed = !d.reason || d.reason.kind === 'completed';
      const citations = this.search.finish(sid,completed);
      this.toolImages.finish(sid);
      this.learning.finish(sid);
      if (!completed) {
        if (buf) {
          buf.draft = undefined;
          buf.finalText = '';
          buf.fallbackToolText = '';
          buf.deliverToQqOverride = null;
        }
        if (d.reason?.kind === 'error') {
          const errMsg = String(d.reason?.error?.message ?? 'DSH 回合执行失败');
          const errEntry                  = {
            id: `tl_${randomUUID().slice(0, 12)}`,
            sessionId: sid,
            bindingKey: binding?.bindingKey ?? null,
            direction: 'system',
            source: 'dsh_web',
            senderId: 'dsh-system',
            senderName: 'DSH 系统',
            conversationType: binding?.conversationType ?? 'direct',
            text: `回合执行失败：${errMsg}`,
            bubbles: [{ kind: 'text', text: `⚠️ 回合执行失败：${errMsg}`, delivered: false }],
            status: 'failed',
            errorText: errMsg,
            createdAt: new Date().toISOString(),
          };
          this.store.appendTimeline(errEntry);
          this.sse.publish('timeline_entry', { entry: errEntry, binding }, sid);
        }
        return;
      }
      if (!buf) return;
      const silent = this.resolveBridge()?.consumeSilence?.(sid, buf.lastTurn);
      const replyText = (buf.finalText || '').trim();
      const deliverToQq = buf.deliverToQqOverride;
      const source = buf.lastSource;
      const draft = buf.draft;
      buf.draft = undefined;
      buf.finalText = '';
      buf.fallbackToolText = '';
      buf.deliverToQqOverride = null;
      if (silent || !replyText) return;

      void this.deliverAssistantReply(sid, replyText, {
        turnNo: buf.lastTurn,
        citations,
        draft,
        deliverToQq: deliverToQq ?? Boolean(binding?.syncEnabled),
        source,
      });
    }
  }

  // ---------- Outbound Planning, Sticker/Voice Resolution, Pacing & Interruption ----------

          expandStickerDirectives(segments                            , room                    , budget        )                    {
    const out                    = [];
    for (const seg of segments) {
      if (seg.kind !== 'text') {
        out.push(seg);
        continue;
      }
      let cursor = 0;
      let matched = false;
      const re = new RegExp(STICKER_DIRECTIVE_RE.source, STICKER_DIRECTIVE_RE.flags);
      let m                        ;
      while ((m = re.exec(seg.text)) !== null) {
        matched = true;
        const before = seg.text.slice(cursor, m.index).trim();
        if (before) {
          out.push({
            kind: 'text',
            index: out.length,
            text: before,
            delayMs: out.length === 0 ? seg.delayMs : 450,
          });
        }
        const tag = m[1].trim();
        const found = this.store.findStickerByTag(tag, room);
        if (found && !out.some(s => s.kind === 'sticker')) out.push({
          kind: 'sticker',
          index: out.length,
          stickerId: found?.stickerId,
          tag,
          localPath: found?.localPath,
          delayMs: 350,
        });
        cursor = m.index + m[0].length;
      }
      if (!matched) {
        out.push({ ...seg, index: out.length });
      } else {
        const after = seg.text.slice(cursor).trim();
        if (after) {
          out.push({ kind: 'text', index: out.length, text: after, delayMs: 450 });
        }
      }
    }
    if (!out.length || out.length > budget) {
      // Keep the original text budget even if one sticker would split a bubble in two.
      const plain = segments.map(s => s.kind === 'text' ? { ...s, text: s.text.replace(STICKER_DIRECTIVE_RE, '').trim() } : s)
        .filter(s => s.kind !== 'text' || s.text);
      return plain;
    }
    return out.map((s, index) => ({ ...s, index }));
  }

          capabilitiesForBinding(binding                        )                      {
    if (!binding) return QQ_OFFICIAL_CAPABILITIES;
    const transport = this.transports.get(binding.botId);
    return transport?.capabilities ?? QQ_OFFICIAL_CAPABILITIES;
  }

  // In-process hooks only. They are deliberately absent from the HTTP API.
  getLiveToolInput(sessionId       ,inputId       ,messageId       ) {
    return this.toolImages.input(sessionId,inputId,messageId);
  }

  deliverToolImage(request                 ) {
    return this.toolImages.deliver(request);
  }

  async deliverAssistantReply(
    sessionId        ,
    rawText        ,
    opts                                                                                                                                       
                                                                                                                  = {},
  )                           {
    this.attachBridgeIfReady();
    const binding = this.store.getBindingBySessionId(sessionId);
    const bot = binding ? this.store.getBot(binding.botId) : null;
    const transport = binding ? this.transports.get(binding.botId) ?? null : null;
    const settings = this.store.getSettings();
    const bridge = this.resolveBridge();
    const capabilities = this.capabilitiesForBinding(binding);

    let plan                  ;
    if (bridge) {
      plan = bridge.planOutbound({
        turnNo: opts.turnNo,
        sessionId,
        rawText,
        capabilities,
      });
    } else {
      plan = {
        contractVersion: 1,
        planId: `plan_${randomUUID().slice(0, 10)}`,
        sessionId,
        roleId: 'companion-default',
        audienceId: binding ? bindingAudience(binding) : `session:${sessionId}`,
        fieldType: binding?.conversationType === 'group' ? 'public_group' : 'private_dm',
        sanitizedText: rawText.trim(),
        segments: [{ kind: 'text', index: 0, text: rawText.trim(), delayMs: 0 }],
        totalDelayMs: 0,
        pacingFactor: 1,
        cappedByChannelBudget: false,
        originalSegmentCount: 1,
        energy: 80,
        sleepState: 'awake',
        moodDesc: '平静',
        createdAtIso: new Date().toISOString(),
      };
    }

    const group = binding?.conversationType === 'group';
    const cap = group ? capabilities.maxPassiveBubblesGroup : capabilities.maxPassiveBubblesPrivate;
    const passiveWindowMs = group ? capabilities.passiveWindowGroupMs : capabilities.passiveWindowPrivateMs;
    const passiveFresh = Boolean(binding?.lastPassiveMsgId && binding.lastPassiveMsgAt &&
      Date.now() - binding.lastPassiveMsgAt < passiveWindowMs);
    const budget = Math.max(0, cap - (passiveFresh ? binding?.lastPassiveUsedCount ?? 0 : 0));
    // Tool and search receipts stay a single passive text reply. Their content never
    // becomes a sticker directive, TTS input, or a new agent message.
    const segments                    = opts.passiveReceipt
      ? [{ kind: 'text', text: plan.sanitizedText, delayMs: 0, index: 0 }]
      : this.expandStickerDirectives(plan.segments, binding?.conversationType, budget);
    // Attach verified sources to the last existing text bubble. Never
    // create a second reply or let URLs become speech or sticker commands.
    let citationText = '';
    if (opts.citations?.length) {
      const last = segments.findLastIndex(s=>s.kind==='text' && !!s.text.trim());
      const seg = segments[last];
      const missing = opts.citations.filter(url=>!plan.sanitizedText.includes(url));
      if (seg?.kind==='text' && missing.length) {
        citationText = '\n\n来源\n'+missing.join('\n');
        segments[last] = { ...seg, text:seg.text+citationText };
      }
    }
    const initialBubbles                   = segments.map((s) => this.segmentToBubble(s, false));
    const stickerStart = opts.draft?.started ?? Date.now();
    const emptyDirective = !segments.length && plan.segments.some(s => s.kind === 'text' && /\[(?:sticker|表情)[:：]/iu.test(s.text));

    const wantExternalSend = Boolean(
      binding &&
        (opts.deliverToQq ?? binding.syncEnabled) &&
        settings.globalEnabled,
    );
    const effectiveDryRun = Boolean(
      settings.globalDryRun || binding?.dryRun || bot?.dryRun,
    );

    const entry                  = {
      id: `tl_${randomUUID().slice(0, 12)}`,
      sessionId,
      bindingKey: binding?.bindingKey ?? null,
      direction: 'outbound',
      source: opts.source ?? (binding ? 'qq_official' : 'dsh_web'),
      senderId: bot?.botId ?? 'companion',
      senderName: bot?.name ?? '伴侣 AI',
      conversationType: binding?.conversationType ?? 'direct',
      text: plan.sanitizedText + citationText,
      bubbles: initialBubbles,
      status: 'pending',
      planId: plan.planId,
      moodDesc: plan.moodDesc,
      createdAt: new Date().toISOString(),
    };
    this.store.appendTimeline(entry);
    this.sse.publish('timeline_entry', { entry, binding, plan }, sessionId);

    // Abort any older delivery on this session before starting new one
    this.activeDeliveries.get(sessionId)?.controller.abort();
    const abort = new AbortController();
    const providerMessageIds           = [];
    const providerQuoteIds           = [];
    this.activeDeliveries.set(sessionId, {
      controller: abort, speaker: opts.draft?.sender, receipts: providerQuoteIds,
    });

    const bubbles = [...initialBubbles];
    let deliveredCount = 0;
    let interrupted = emptyDirective;
    let failedReason                = emptyDirective ? '表情不可用，已取消' : null;
    let failedCode                = null;
    let passiveUsed = binding?.lastPassiveUsedCount ?? 0;

    const mediaConfig = this.store.getMediaConfig();
    const policy = this.mediaPolicy.signal;
    const speech = !opts.passiveReceipt && !opts.citations?.length && binding && wantExternalSend && !effectiveDryRun && bot?.enabled &&
      transport?.getStatus().state === 'connected' && (capabilities.supportsVoiceAudio || capabilities.supportsVoiceSilk)
      ? chooseSpeech(mediaConfig, segments, binding.conversationType, budget) : undefined;
    // Keep the final voice aligned if an earlier sticker is withdrawn.
    let voiceAt = speech?.both ? segments.length : speech?.first;
    let mediaNotice                    ;
    try {
      // In dual mode text goes out immediately. Synthesize only after all ordinary
      // segments have succeeded, leaving the original reply intact on any failure.
      for (let i = 0; i < segments.length || i === voiceAt; i++) {
        if (speech && i === voiceAt &&
            !policy.aborted && !opts.draft?.muted && !opts.draft?.redirected) {
          try {
            const voice = await synthesize(mediaConfig, speech, plan.moodDesc, this.models, this.media,
              AbortSignal.any([policy, abort.signal, AbortSignal.timeout(20_000)]));
            segments.splice(i, speech.both ? 0 : speech.texts,
              { ...voice, index: i, delayMs: speech.both ? 0 : segments[i].delayMs });
            bubbles.splice(i, speech.both ? 0 : speech.texts, this.segmentToBubble(segments[i], false));
          } catch {
            abort.signal.throwIfAborted();
            mediaNotice = '语音生成未完成，本轮保留文字';
          }
        }
        const seg = segments[i];
        if (!seg) break;
        if (seg.kind === 'voice' && seg.textAlreadySent && passiveFresh &&
            Date.now() - binding .lastPassiveMsgAt  >= passiveWindowMs) {
          segments.pop();
          bubbles.pop();
          mediaNotice = '被动回复窗口已过期，本轮保留文字';
          break;
        }
        if (policy.aborted && wantExternalSend && !effectiveDryRun) {
          const current = this.store.getSettings();
          if (!current.globalEnabled || current.globalDryRun) {
            interrupted = true;
            failedReason = 'IM 投递设置已更改';
            break;
          }
        }
        const scaledDelay = Math.max(0, Math.round((seg.delayMs ?? 0) * this.pacingScale));
        if (scaledDelay > 0) {
          await sleepAbortable(scaledDelay, abort.signal);
        } else if (abort.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        if (seg.kind === 'sticker' && binding && wantExternalSend && !effectiveDryRun) {
          const latest = this.store.getBinding(binding.bindingKey);
          const available = seg.stickerId && this.store.getSticker(seg.stickerId);
          const movedOn = group && (Date.now() - stickerStart > 10_000 ||
            latest?.lastPassiveMsgId !== binding.lastPassiveMsgId ||
            (latest?.lastPassiveMsgAt ?? 0) > stickerStart);
          if (!latest || latest.sessionId !== sessionId || latest.dryRun || !latest.syncEnabled) {
            interrupted = true;
            failedReason = '会话投递设置已更改';
            break;
          }
          if (policy.aborted || movedOn || !available || !canSendSticker(available, binding.conversationType) ||
              available.localPath !== seg.localPath || this.store.findStickerByTag(seg.tag, binding.conversationType)?.stickerId !== seg.stickerId) {
            mediaNotice = movedOn ? '群聊已推进，取消延迟表情' : '表情已失效，取消投递';
            if (segments.length === 1) {
              interrupted = true;
              failedReason = mediaNotice;
              break;
            }
            segments.splice(i, 1);
            bubbles.splice(i, 1);
            if (voiceAt !== undefined && voiceAt > i) voiceAt--;
            for (let j = i; j < segments.length; j++) segments[j] = { ...segments[j], index: j };
            i--;
            continue;
          }
        }

        if ((opts.draft?.redirected || opts.draft?.muted) && deliveredCount === 0) {
          interrupted = true;
          failedReason = opts.draft.muted ? 'group_quiet_active' : 'mentioned_other_member';
          break;
        }
        if (!wantExternalSend || effectiveDryRun) {
          bubbles[i] = { ...bubbles[i], delivered: true };
          deliveredCount++;
          continue;
        }
        if (!bot?.enabled || !transport || transport.getStatus().state !== 'connected') {
          failedCode = 'not_connected';
          failedReason = !bot?.enabled ? 'QQ 机器人未启用' : 'QQ 机器人未连接';
          break;
        }

        if (opts.passiveReceipt && (!opts.passiveReceipt.valid() || !plan.sanitizedText.trim() ||
            (binding .lastPassiveMsgId === opts.passiveReceipt.messageId && passiveUsed >= cap))) {
          interrupted = true;
          failedReason = opts.source==='tool_reply' ? 'tool_reply_expired' : 'search_no_longer_valid';
          break;
        }
        const target                      = {
          conversationType: binding .conversationType,
          chatId: binding .chatId,
          passiveMsgId: opts.passiveReceipt?.messageId ??
            (passiveFresh && Date.now() - binding .lastPassiveMsgAt  < passiveWindowMs ? binding .lastPassiveMsgId : null),
          passiveRepliesUsed: opts.passiveReceipt && binding .lastPassiveMsgId !== opts.passiveReceipt.messageId ? 0 : passiveUsed,
          msgSeqOffset: i,
          preferMarkdown: !opts.passiveReceipt && !opts.citations?.length && (bot?.markdownEnabled ?? false),
        };

        const res = await transport.sendSegment(target, seg, abort.signal);
        if (res.ok) {
          if (opts.draft) opts.draft.sent = true;
          if (res.usedPassiveWindow && (!opts.passiveReceipt || binding .lastPassiveMsgId === opts.passiveReceipt.messageId)) passiveUsed++;
          if (res.providerMessageId) providerMessageIds.push(res.providerMessageId);
          const quote = res.providerQuoteId === undefined ? res.providerMessageId : res.providerQuoteId;
          if (quote) providerQuoteIds.push(quote);
          if (res.degradedToText && seg.kind === 'voice') {
            bubbles[i] = { kind: 'text', text: seg.text, delayMs: seg.delayMs };
            mediaNotice = '语音投递失败，已改发文字';
          }
          bubbles[i] = { ...bubbles[i], delivered: true, providerMessageId: res.providerMessageId };
          deliveredCount++;
        } else {
          failedCode = res.errorCode ?? 'upstream_error';
          failedReason = res.errorMessage ?? res.errorCode ?? 'send_failed';
          break;
        }
      }
    } catch (err     ) {
      if (abort.signal.aborted || err?.name === 'AbortError') {
        interrupted = true;
      } else {
        failedReason = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (this.activeDeliveries.get(sessionId)?.controller === abort) {
        this.activeDeliveries.delete(sessionId);
      }
    }

    // A later inbound message owns a fresh counter. Do not charge it for
    // segments sent against the previous passive message ID.
    if (binding && passiveFresh && passiveUsed !== binding.lastPassiveUsedCount &&
        this.store.getBinding(binding.bindingKey)?.lastPassiveMsgId === binding.lastPassiveMsgId) {
      this.store.updateBinding(binding.bindingKey, {
        lastPassiveUsedCount: passiveUsed,
        lastMessageAt: new Date().toISOString(),
      });
    }

    const totalCount = segments.length;
    const status                            = interrupted
      ? 'interrupted'
      : failedReason
        ? 'failed'
        : wantExternalSend && effectiveDryRun
          ? 'dry_run'
          : 'sent';

    const outcomeCode = interrupted
      ? 'DELIVERED_INTERRUPTED'
      : failedReason
        ? failedCode === 'quota_exhausted'
          ? 'SM_QUOTA_EXHAUSTED'
          : failedCode === 'rate_limited'
            ? 'SM_RATE_LIMITED_429'
            : 'SM_UPSTREAM_OUTAGE'
        : 'DELIVERED_OK';

    const settledAtIso = new Date().toISOString();
    const updated =
      this.store.updateTimelineEntry(sessionId, entry.id, {
        bubbles,
        status,
        ...(wantExternalSend && !effectiveDryRun && status === 'sent' && deliveredCount > 0 &&
            deliveredCount === totalCount && { deliveredAtIso: settledAtIso }),
        errorText: failedReason ?? mediaNotice,
      }) ?? { ...entry, bubbles, status, errorText: failedReason ?? mediaNotice };

    bridge?.settleDelivery({
      deliveryMode: !wantExternalSend ? 'local' : effectiveDryRun ? 'dry_run' : 'external',
      planId: plan.planId,
      sessionId,
      chatId: binding?.chatId,
      deliveredCount,
      totalCount,
      interrupted,
      outcomeCode,
      providerMessageIds,
      providerQuoteIds,
      failedReason,
      settledAtIso,
    });

    this.sse.publish('timeline_updated', { entry: updated, binding }, sessionId);
    return updated;
  }

          segmentToBubble(seg                 , delivered         )                 {
    if (seg.kind === 'text') {
      return { kind: 'text', text: seg.text, delayMs: seg.delayMs, delivered };
    }
    if (seg.kind === 'sticker') {
      const assetUrl = seg.localPath
        ? `/api/companion-im/assets/stickers/${encodeURIComponent(basename(seg.localPath))}`
        : seg.url;
      return { kind: 'sticker', tag: seg.tag, assetUrl, delayMs: seg.delayMs, delivered };
    }
    if (seg.kind === 'image') {
      const assetUrl = seg.localPath
        ? `/api/companion-im/assets/media/${encodeURIComponent(basename(seg.localPath))}`
        : seg.url;
      return { kind: 'image', text: seg.alt, assetUrl, mimeType: seg.mimeType, delayMs: seg.delayMs, delivered };
    }
    if (seg.kind === 'voice') {
      const assetUrl = seg.localPath
        ? `/api/companion-im/assets/media/${encodeURIComponent(basename(seg.localPath))}`
        : undefined;
      return { kind: 'voice', text: seg.text, assetUrl, mimeType: seg.mimeType, delayMs: seg.delayMs, delivered };
    }
    return {
      kind: 'file',
      fileName: seg.fileName ?? basename(seg.localPath),
      assetUrl: `/api/companion-im/assets/media/${encodeURIComponent(basename(seg.localPath))}`,
      mimeType: seg.mimeType,
      delayMs: seg.delayMs,
      delivered,
    };
  }

  // ---------- ③ Real Proactive Outbox Delivery ----------

  async deliverProactiveOutbox(
    receipt                         ,
  )                                                                               {
    const binding = receipt.targetSessionId ? this.store.getBindingBySessionId(receipt.targetSessionId)
      : this.store.findBindingByAudienceId(receipt.audienceId);
    if (!binding) return 'channel_gone';
    if (receipt.audienceId!==bindingAudience(binding)) return 'channel_gone';
    const bot = this.store.getBot(binding.botId);
    if (!bot) return 'channel_gone';

    const settings = this.store.getSettings();
    const effectiveDryRun = Boolean(settings.globalDryRun || binding.dryRun || bot.dryRun);
    if (effectiveDryRun) {
      this.appendProactiveTimeline(binding, receipt, 'dry_run', null);
      return 'dry_run';
    }
    if (!bot.allowProactive || !binding.syncEnabled) return 'channel_ignored';

    if (!settings.globalEnabled || !bot.enabled) return 'waiting';
    const transport = this.transports.get(bot.botId);
    if (!transport || transport.getStatus().state !== 'connected') return 'waiting';

    // Prefer fresh passive window if available (zero proactive quota consumption!)
    const caps = transport.capabilities;
    const winMs = binding.conversationType === 'group' ? caps.passiveWindowGroupMs : caps.passiveWindowPrivateMs;
    const maxPassive = binding.conversationType === 'group' ? caps.maxPassiveBubblesGroup : caps.maxPassiveBubblesPrivate;
    const canUsePassive = Boolean(
      binding.lastPassiveMsgId &&
        binding.lastPassiveMsgAt &&
        Date.now() - binding.lastPassiveMsgAt < winMs &&
        binding.lastPassiveUsedCount < maxPassive,
    );

    const res = canUsePassive
      ? await transport.sendSegment(
          {
            conversationType: binding.conversationType,
            chatId: binding.chatId,
            passiveMsgId: binding.lastPassiveMsgId,
            passiveRepliesUsed: binding.lastPassiveUsedCount,
            preferMarkdown: false,
          },
          { kind: 'text', index: 0, text: receipt.text, delayMs: 0 },
        )
      : await transport.sendProactiveText(
          {
            conversationType: binding.conversationType,
            chatId: binding.chatId,
            preferMarkdown: false,
          },
          receipt.text,
        );

    if (res.ok) {
      if (res.usedPassiveWindow) {
        this.store.updateBinding(binding.bindingKey, {
          lastPassiveUsedCount: binding.lastPassiveUsedCount + 1,
          lastMessageAt: new Date().toISOString(),
        });
      } else {
        this.store.updateBinding(binding.bindingKey, { lastMessageAt: new Date().toISOString() });
      }
      this.appendProactiveTimeline(binding, receipt, 'sent', res.providerMessageId ?? null);
      return 'sent';
    }

    if (res.errorCode === 'proactive_refused') {
      this.appendProactiveTimeline(binding, receipt, 'failed', null, res.errorMessage ?? 'proactive_refused');
      return 'channel_ignored';
    }
    return 'waiting';
  }

          appendProactiveTimeline(
    binding                 ,
    receipt                         ,
    status                           ,
    providerMessageId               ,
    errorText                = null,
  )                  {
    const entry                  = {
      id: `tl_${randomUUID().slice(0, 12)}`,
      sessionId: binding.sessionId,
      bindingKey: binding.bindingKey,
      direction: 'outbound',
      source: 'proactive_outbox',
      senderId: binding.botId,
      senderName: `主动搭话 (${receipt.producerKind})`,
      conversationType: binding.conversationType,
      text: receipt.text,
      bubbles: [
        {
          kind: 'text',
          text: receipt.text,
          delivered: status === 'sent',
          providerMessageId: providerMessageId ?? undefined,
        },
      ],
      status,
      errorText,
      createdAt: new Date().toISOString(),
    };
    this.store.appendTimeline(entry);
    this.sse.publish('timeline_entry', { entry, binding, outbox: receipt }, binding.sessionId);
    this.sse.publish('outbox_updated', { messageId: receipt.messageId, status }, binding.sessionId);
    return entry;
  }

  // ---------- Deeply Coupled Frontend IM Actions ----------

  async sendFromFrontendIm(params   
                               
                           
                                                                  
                                   
                                
                                  
                                
                                       
                                         
                                               
   )                                                                                                      {
    this.attachBridgeIfReady();
    const mode = params.mode ?? 'to_agent';
    const text = String(params.text ?? '').trim();
    const binding = this.store.getBindingBySessionId(params.sessionId);
    const sticker = params.stickerId ? this.store.getSticker(params.stickerId) : null;
    if (params.stickerId && (!sticker || !canSendSticker(sticker, binding?.conversationType))) {
      return { ok: false, error: '该表情尚未通过审核或不属于此会话范围' };
    }

    let uploadedMedia                                                               = null;
    if (params.imageBase64) {
      const cleanB64 = params.imageBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length > 0) {
        uploadedMedia = this.media.saveMediaBuffer(buf, params.imageName || 'upload.png');
      }
    }

    if (!text && !sticker && !uploadedMedia) {
      return { ok: false, error: '消息内容不能为空' };
    }

    // Mode 1: Direct human operator message straight to QQ (bypass LLM)
    if (mode === 'direct_qq') {
      if (!binding) return { ok: false, error: '当前会话尚未绑定 QQ 频道' };
      const segments                    = [];
      if (text) segments.push({ kind: 'text', index: segments.length, text, delayMs: 0 });
      if (uploadedMedia) {
        segments.push({
          kind: 'image',
          index: segments.length,
          localPath: uploadedMedia.localPath,
          mimeType: uploadedMedia.mimeType,
          delayMs: 0,
        });
      }
      if (sticker) {
        segments.push({
          kind: 'sticker',
          index: segments.length,
          stickerId: sticker.stickerId,
          tag: sticker.tag,
          localPath: sticker.localPath,
          delayMs: 0,
        });
      }

      const transport = this.transports.get(binding.botId);
      const settings = this.store.getSettings();
      const bot = this.store.getBot(binding.botId);
      const dryRun = Boolean(settings.globalDryRun || binding.dryRun || bot?.dryRun);
      const bubbles                   = [];
      let failedReason                = null;

      for (const seg of segments) {
        if (dryRun) {
          bubbles.push(this.segmentToBubble(seg, true));
          continue;
        }
        if (!settings.globalEnabled || !bot?.enabled || !transport || transport.getStatus().state !== 'connected') {
          failedReason = !settings.globalEnabled || !bot?.enabled ? 'QQ 机器人未启用' : 'QQ 机器人未连接';
          bubbles.push(this.segmentToBubble(seg, false));
          continue;
        }
        const res = await transport.sendSegment(
          {
            conversationType: binding.conversationType,
            chatId: binding.chatId,
            passiveMsgId: binding.lastPassiveMsgId,
            passiveRepliesUsed: binding.lastPassiveUsedCount,
          },
          seg,
        );
        bubbles.push({
          ...this.segmentToBubble(seg, res.ok),
          providerMessageId: res.providerMessageId,
        });
        if (!res.ok) failedReason = res.errorMessage ?? res.errorCode ?? 'send_failed';
      }

      const entry                  = {
        id: `tl_${randomUUID().slice(0, 12)}`,
        sessionId: params.sessionId,
        bindingKey: binding.bindingKey,
        direction: 'outbound',
        source: 'dsh_web',
        senderId: 'operator',
        senderName: '人工代发 (DSH)',
        conversationType: binding.conversationType,
        text: text || (sticker ? `[表情:${sticker.tag}]` : '[图片]'),
        bubbles,
        status: failedReason ? 'failed' : dryRun ? 'dry_run' : 'sent',
        errorText: failedReason,
        createdAt: new Date().toISOString(),
      };
      this.store.appendTimeline(entry);
      this.sse.publish('timeline_entry', { entry, binding }, params.sessionId);
      return { ok: !failedReason, entry, error: failedReason ?? undefined };
    }

    // Mode 2: Simulate QQ inbound message through full debounce/gate/agent pipeline
    if (mode === 'simulate_inbound') {
      const botId = binding?.botId ?? this.store.listBots()[0]?.botId ?? 'local_sim';
      const env                           = {
        platform: binding?.platform ?? 'local_im',
        botId,
        chatId: binding?.chatId ?? params.sessionId,
        conversationType: binding?.conversationType ?? 'direct',
        senderId: params.simulateSenderId?.trim() || 'sim_user',
        senderName: params.simulateSenderName?.trim() || '模拟用户',
        text: text || (sticker ? `[表情:${sticker.tag}]` : ''),
        directMentioned: params.simulateDirectMentioned ?? true,
        isOwner: !params.simulateSenderId,
        attachments: uploadedMedia
          ? [{ kind: 'image', localPath: uploadedMedia.localPath, mimeType: uploadedMedia.mimeType }]
          : undefined,
      };
      const res = await this.handleInboundEnvelope(env, { bypassGlobalToggle: true, immediate: true });
      return { ok: true, entry: res.entry ?? null };
    }

    // Mode 3 (default): Send from session-window IM composer directly into DSH Agent turn
    const attachments = [];
    if (uploadedMedia) {
      attachments.push({ kind: 'image'         , localPath: uploadedMedia.localPath, mimeType: uploadedMedia.mimeType });
    }
    if (sticker) {
      attachments.push({
        kind: 'image'         ,
        localPath: sticker.localPath,
        mimeType: sticker.mimeType,
        fileName: `${sticker.tag}.png`,
      });
    }
    const env                           = {
      platform: binding?.platform ?? 'local_im',
      botId: binding?.botId ?? 'local_im',
      chatId: binding?.chatId ?? params.sessionId,
      conversationType: binding?.conversationType ?? 'direct',
      senderId: 'dsh-web-user',
      senderName: '主人 (伴侣 IM)',
      text: text || (sticker ? `[表情:${sticker.tag}]` : ''),
      directMentioned: true,
      isOwner: true,
      attachments: attachments.length > 0 ? attachments : undefined,
      receivedAtIso: new Date().toISOString(),
    };
    const virtualBinding                  = binding ?? {
      bindingKey: `local:direct:${params.sessionId}`,
      botId: 'local_im',
      platform: 'local_im',
      conversationType: 'direct',
      chatId: params.sessionId,
      sessionId: params.sessionId,
      title: '当前 DSH 会话',
      syncEnabled: false,
      dryRun: true,
      presetId: this.config.ownerPresetId,
      nonMentionObserved: false,
      lastPassiveMsgId: null,
      lastPassiveMsgAt: null,
      lastPassiveUsedCount: 0,
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    };

    const entry = this.recordInboundTimeline(virtualBinding, env, 'sent', null);
    const submitted = await this.submitInboundToDsh(virtualBinding, env, {
      deliverToQq: params.deliverToQq ?? Boolean(binding?.syncEnabled),
    });
    return {
      ok: true,
      entry,
      error: submitted ? undefined : '已记录至 IM 时间线（当前会话 Agent 未激活，请在主会话激活后自动对话）',
    };
  }

  // ---------- Query & Snapshot Helpers for UI ----------

  getSessionDetail(sessionId        )   
                               
                                             
                                           
                                                  
                                    
                                      
    {
    this.attachBridgeIfReady();
    const binding = this.store.getBindingBySessionId(sessionId);
    const botRaw = binding ? this.store.getBot(binding.botId) : null;
    const bridge = this.resolveBridge();
    let companionSnapshot      = null;
    if (bridge) {
      try {
        companionSnapshot = bridge.getSessionSnapshot(sessionId);
      } catch {
        companionSnapshot = null;
      }
    }
    return {
      sessionId,
      binding,
      bot: botRaw ? this.toPublicBot(botRaw) : null,
      timeline: this.store.getTimeline(sessionId, 120),
      companionSnapshot,
      bridgeConnected: Boolean(bridge),
    };
  }

  getBootstrapPayload()   
                                      
                                          
                                                                        
                                       
                                         
                                    
                                                        
                                                      
                                                                          
    {
    this.attachBridgeIfReady();
    const bridge = this.resolveBridge();
    return {
      bridgeConnected: Boolean(bridge),
      bridgeVersion: bridge?.pluginVersion ?? null,
      settings: this.store.getSettings(),
      bots: this.listPublicBots(),
      bindings: this.store.listBindings(),
      aliases: this.store.listAliases(),
      stickers: this.store.listStickers().map(stickerView),
      qrSession: this.qrLogin.getCurrent(),
      presets: {
        owner: this.config.ownerPresetId,
        social: this.config.socialPresetId,
      },
    };
  }
}


//# sourceURL=hub\session-hub.ts