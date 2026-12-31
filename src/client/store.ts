/**
 * Shared client-side reactive store + SSE subscriber for `dsh-companion-im`.
 * Synchronizes all 6 DSH UI slots (`sidebar.session.row.leading`, `conversation.session.header.actions`,
 * `conversation.chat.turnTail`, `conversation.input.dock`, `sidebar.right.pane.tab`, and `main`)
 * over one shared same-origin `/api/companion-im/events` SSE connection.
 */

export interface ClientBot {
  readonly botId: string;
  readonly name: string;
  readonly platform: string;
  readonly enabled: boolean;
  readonly dryRun: boolean;
  readonly appId: string;
  readonly appSecretSet: boolean;
  readonly ownerOpenid: string;
  readonly groupPolicy: 'mention_only' | 'allow_interject';
  readonly markdownEnabled: boolean;
  readonly allowProactive: boolean;
  readonly connectionState: 'idle' | 'connecting' | 'connected' | 'error';
  readonly lastError: string | null;
  readonly lastConnectedAt: string | null;
  readonly nonMentionGroupObserved: boolean;
}

export interface ClientBinding {
  readonly bindingKey: string;
  readonly botId: string;
  readonly platform: string;
  readonly conversationType: 'direct' | 'group';
  readonly chatId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly syncEnabled: boolean;
  readonly searchEnabled?: boolean;
  readonly searchRule?: import('../search-config.ts').SearchRule;
  readonly dryRun: boolean;
  readonly presetId: string;
  readonly nonMentionObserved: boolean;
  readonly lastPassiveMsgId: string | null;
  readonly lastPassiveMsgAt?: number | null;
  readonly lastPassiveUsedCount: number;
  readonly lastMessageAt: string | null;
}

export interface ClientAlias {
  readonly key: string;
  readonly platform: string;
  readonly externalId: string;
  readonly nickname: string;
  readonly note: string;
  readonly isOwner: boolean;
}

export interface ClientSticker {
  readonly stickerId: string;
  readonly tags?: readonly string[];
  readonly source?: 'upload' | 'group';
  readonly status?: 'pending' | 'ready';
  readonly confidence?: number;
  readonly edited?: boolean;
  readonly tag: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly assetUrl: string;
  readonly createdAt: string;
}

export interface ClientTimelineBubble {
  readonly kind: 'text' | 'image' | 'sticker' | 'voice' | 'file';
  readonly text?: string;
  readonly tag?: string;
  readonly assetUrl?: string;
  readonly fileName?: string;
  readonly mimeType?: string;
  readonly delayMs?: number;
  readonly delivered?: boolean;
  readonly providerMessageId?: string;
}

export interface ClientTimelineEntry {
  readonly id: string;
  readonly sessionId: string;
  readonly bindingKey: string | null;
  readonly direction: 'inbound' | 'outbound' | 'system';
  readonly source: 'qq_official' | 'onebot_v11' | 'dsh_web' | 'proactive_outbox' | 'local_debug';
  readonly senderId: string;
  readonly senderName: string;
  readonly senderNameSource?: 'manual' | 'self' | 'card' | 'peers' | 'account' | 'fallback';
  readonly groupCardPresent?: boolean;
  readonly conversationType: 'direct' | 'group';
  readonly directMentioned?: boolean;
  readonly text: string;
  readonly bubbles: readonly ClientTimelineBubble[];
  readonly status: 'pending' | 'sent' | 'interrupted' | 'skipped' | 'dry_run' | 'failed';
  readonly skipReason?: string | null;
  readonly errorText?: string | null;
  readonly planId?: string | null;
  readonly deliveredAtIso?: string;
  readonly moodDesc?: string | null;
  readonly createdAt: string;
}

export interface ClientQrSession {
  readonly qrId: string;
  readonly status: 'starting' | 'waiting_scan' | 'scanned' | 'success' | 'failed' | 'cancelled';
  readonly qrUrl: string | null;
  readonly qrDataUrl: string | null;
  readonly botId: string | null;
  readonly appId: string | null;
  readonly error: string | null;
  readonly updatedAt: string;
}

export interface ClientSessionDetail {
  readonly sessionId: string;
  readonly binding: ClientBinding | null;
  readonly bot: ClientBot | null;
  readonly timeline: readonly ClientTimelineEntry[];
  readonly companionSnapshot: any;
  readonly bridgeConnected: boolean;
}

export interface ClientImSettings {
  readonly globalEnabled: boolean;
  readonly globalDryRun: boolean;
  readonly defaultSyncDshToQq: boolean;
  readonly ttsEnabled: boolean;
  readonly ttsEndpointUrl: string;
  readonly ttsVoice: string;
}

export interface CompanionImStoreState {
  readonly loaded: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly sseConnected: boolean;
  readonly bridgeConnected: boolean;
  readonly bridgeVersion: string | null;
  readonly settings: ClientImSettings;
  readonly bots: readonly ClientBot[];
  readonly bindings: readonly ClientBinding[];
  readonly aliases: readonly ClientAlias[];
  readonly stickers: readonly ClientSticker[];
  readonly qrSession: ClientQrSession | null;
  readonly presets: { readonly owner: string; readonly social: string };
  readonly sessionsById: Readonly<Record<string, ClientSessionDetail>>;
  readonly psycheOverview: any;
}

const API_BASE = '/api/companion-im';

export async function apiJson<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok && data && typeof data === 'object' && !('ok' in data)) {
    throw new Error(`HTTP ${res.status}`);
  }
  return data as T;
}

function initialState(): CompanionImStoreState {
  return {
    loaded: false,
    loading: false,
    error: null,
    sseConnected: false,
    bridgeConnected: false,
    bridgeVersion: null,
    settings: {
      globalEnabled: true,
      globalDryRun: false,
      defaultSyncDshToQq: true,
      ttsEnabled: false,
      ttsEndpointUrl: '',
      ttsVoice: 'zh-CN-XiaoxiaoNeural',
    },
    bots: [],
    bindings: [],
    aliases: [],
    stickers: [],
    qrSession: null,
    presets: { owner: 'companion-owner-private', social: 'companion-social' },
    sessionsById: {},
    psycheOverview: null,
  };
}

class CompanionImClientStore {
  private state: CompanionImStoreState = initialState();
  private readonly listeners = new Set<() => void>();
  private eventSource: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private readonly loadingSessions = new Set<string>();

  getSnapshot = (): CompanionImStoreState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (!this.started && typeof window !== 'undefined') {
      this.start();
    }
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setState(updater: (prev: CompanionImStoreState) => CompanionImStoreState): void {
    this.state = updater(this.state);
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // ignore listener error
      }
    }
  }

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    void this.refreshBootstrap();
    this.connectSse();
  }

  stop(): void {
    this.started = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
        // ignore
      }
      this.eventSource = null;
    }
  }

  private connectSse(): void {
    if (!this.started || typeof EventSource === 'undefined') return;
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
        // ignore
      }
    }
    const es = new EventSource(`${API_BASE}/events`);
    this.eventSource = es;

    es.addEventListener('connected', () => {
      this.setState((s) => ({ ...s, sseConnected: true }));
    });
    es.onerror = () => {
      this.setState((s) => ({ ...s, sseConnected: false }));
      try {
        es.close();
      } catch {
        // ignore
      }
      this.eventSource = null;
      if (this.started && !this.reconnectTimer) {
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.connectSse();
        }, 3500);
      }
    };

    const parsePayload = (ev: MessageEvent): any => {
      try {
        return JSON.parse(ev.data);
      } catch {
        return null;
      }
    };

    es.addEventListener('timeline_entry', (ev: any) => {
      const msg = parsePayload(ev);
      const entry = msg?.payload?.entry as ClientTimelineEntry | undefined;
      const binding = msg?.payload?.binding as ClientBinding | undefined;
      if (!entry?.sessionId) return;
      this.applyTimelineEntry(entry, binding ?? null);
    });

    es.addEventListener('timeline_updated', (ev: any) => {
      const msg = parsePayload(ev);
      const entry = msg?.payload?.entry as ClientTimelineEntry | undefined;
      const binding = msg?.payload?.binding as ClientBinding | undefined;
      if (!entry?.sessionId) return;
      this.applyTimelineEntry(entry, binding ?? null);
    });

    es.addEventListener('binding_updated', (ev: any) => {
      const msg = parsePayload(ev);
      const binding = msg?.payload?.binding as ClientBinding | undefined;
      if (!binding) return;
      this.setState((s) => {
        const nextBindings = [
          binding,
          ...s.bindings.filter((b) => b.bindingKey !== binding.bindingKey),
        ];
        const prevDetail = s.sessionsById[binding.sessionId];
        const sessionsById = prevDetail
          ? { ...s.sessionsById, [binding.sessionId]: { ...prevDetail, binding } }
          : s.sessionsById;
        return { ...s, bindings: nextBindings, sessionsById };
      });
    });

    es.addEventListener('bot_status', (ev: any) => {
      const msg = parsePayload(ev);
      const bot = msg?.payload?.bot as ClientBot | undefined;
      const deletedBotId = msg?.payload?.deletedBotId as string | undefined;
      if (deletedBotId) {
        this.setState((s) => ({ ...s, bots: s.bots.filter((b) => b.botId !== deletedBotId) }));
        return;
      }
      if (!bot) return;
      this.setState((s) => {
        const exists = s.bots.some((b) => b.botId === bot.botId);
        const bots = exists
          ? s.bots.map((b) => (b.botId === bot.botId ? bot : b))
          : [...s.bots, bot];
        return { ...s, bots };
      });
    });

    es.addEventListener('qr_status', (ev: any) => {
      const msg = parsePayload(ev);
      if (msg?.payload) {
        this.setState((s) => ({ ...s, qrSession: msg.payload as ClientQrSession }));
      }
    });

    es.addEventListener('settings_updated', (ev: any) => {
      const msg = parsePayload(ev);
      if (msg?.payload?.settings) {
        this.setState((s) => ({ ...s, settings: msg.payload.settings }));
      }
    });

    es.addEventListener('aliases_updated', (ev: any) => {
      const msg = parsePayload(ev);
      if (Array.isArray(msg?.payload?.aliases)) {
        this.setState((s) => ({ ...s, aliases: msg.payload.aliases }));
      }
    });

    es.addEventListener('stickers_updated', () => {
      void this.refreshBootstrap();
    });

    for (const evtName of ['life_state_updated', 'turn_cue_prepared', 'delivery_settled', 'outbox_updated', 'outbox_enqueued']) {
      es.addEventListener(evtName, (ev: any) => {
        const msg = parsePayload(ev);
        const sid = msg?.sessionId;
        if (typeof sid === 'string' && sid && this.state.sessionsById[sid]) {
          void this.loadSession(sid, true);
        }
      });
    }
  }

  private applyTimelineEntry(entry: ClientTimelineEntry, binding: ClientBinding | null): void {
    this.setState((s) => {
      const prev = s.sessionsById[entry.sessionId];
      const existingList = prev?.timeline ?? [];
      const idx = existingList.findIndex((e) => e.id === entry.id);
      const nextList =
        idx >= 0
          ? existingList.map((e, i) => (i === idx ? entry : e))
          : [...existingList, entry].slice(-200);

      const nextDetail: ClientSessionDetail = prev
        ? { ...prev, binding: binding ?? prev.binding, timeline: nextList }
        : {
            sessionId: entry.sessionId,
            binding,
            bot: binding ? s.bots.find((b) => b.botId === binding.botId) ?? null : null,
            timeline: nextList,
            companionSnapshot: null,
            bridgeConnected: s.bridgeConnected,
          };

      const nextBindings = binding
        ? [binding, ...s.bindings.filter((b) => b.bindingKey !== binding.bindingKey)]
        : s.bindings;

      return {
        ...s,
        bindings: nextBindings,
        sessionsById: { ...s.sessionsById, [entry.sessionId]: nextDetail },
      };
    });
  }

  async refreshBootstrap(): Promise<void> {
    if (typeof fetch !== 'function') return;
    this.setState((s) => ({ ...s, loading: !s.loaded, error: null }));
    try {
      const res = await apiJson<any>('/bootstrap');
      if (!res?.ok) throw new Error(res?.error || '初始化加载失败');
      this.setState((s) => ({
        ...s,
        loaded: true,
        loading: false,
        error: null,
        bridgeConnected: Boolean(res.bridgeConnected),
        bridgeVersion: res.bridgeVersion ?? null,
        settings: res.settings ?? s.settings,
        bots: Array.isArray(res.bots) ? res.bots : [],
        bindings: Array.isArray(res.bindings) ? res.bindings : [],
        aliases: Array.isArray(res.aliases) ? res.aliases : [],
        stickers: Array.isArray(res.stickers) ? res.stickers : [],
        qrSession: res.qrSession ?? null,
        presets: res.presets ?? s.presets,
      }));
    } catch (err) {
      this.setState((s) => ({
        ...s,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  async loadPsycheOverview(): Promise<void> {
    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/companion/overview', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      this.setState((s) => ({ ...s, psycheOverview: data }));
    } catch {
      // Optional same-origin overview from dsh-companion-lab
    }
  }

  async loadSession(sessionId: string, force = false): Promise<ClientSessionDetail | null> {
    if (!sessionId || typeof fetch !== 'function') return null;
    if (!force && this.loadingSessions.has(sessionId)) return this.state.sessionsById[sessionId] ?? null;
    this.loadingSessions.add(sessionId);
    try {
      const res = await apiJson<any>(`/session?sessionId=${encodeURIComponent(sessionId)}`);
      if (!res?.ok) return null;
      const detail: ClientSessionDetail = {
        sessionId: res.sessionId,
        binding: res.binding ?? null,
        bot: res.bot ?? null,
        timeline: Array.isArray(res.timeline) ? res.timeline : [],
        companionSnapshot: res.companionSnapshot ?? null,
        bridgeConnected: Boolean(res.bridgeConnected),
      };
      this.setState((s) => ({
        ...s,
        sessionsById: { ...s.sessionsById, [sessionId]: detail },
      }));
      return detail;
    } catch {
      return null;
    } finally {
      this.loadingSessions.delete(sessionId);
    }
  }

  async groupTrial(sessionId: string, payload: Record<string, unknown>) {
    const res = await apiJson('/session/group-trial', {
      method: 'POST', body: JSON.stringify({ ...payload, sessionId }),
    });
    if (!res?.ok) throw new Error(res?.error ?? '无法读取群聊规则');
    return res.result;
  }

  async sendMessage(payload: {
    sessionId: string;
    text?: string;
    mode?: 'to_agent' | 'direct_qq' | 'simulate_inbound';
    deliverToQq?: boolean;
    stickerId?: string;
    imageBase64?: string;
    imageName?: string;
    simulateSenderId?: string;
    simulateSenderName?: string;
    simulateDirectMentioned?: boolean;
  }): Promise<{ ok: boolean; error?: string }> {
    const res = await apiJson<any>('/session/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res?.entry) {
      this.applyTimelineEntry(res.entry, this.state.sessionsById[payload.sessionId]?.binding ?? null);
    }
    return { ok: Boolean(res?.ok), error: res?.error };
  }

  async bindSession(payload: {
    sessionId: string;
    botId: string;
    conversationType: 'direct' | 'group';
    chatId: string;
    title?: string;
    syncEnabled?: boolean;
  }): Promise<{ ok: boolean; error?: string }> {
    const res = await apiJson<any>('/session/bind', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res?.ok) {
      await this.refreshBootstrap();
      await this.loadSession(payload.sessionId, true);
    }
    return { ok: Boolean(res?.ok), error: res?.error };
  }

  async updateBinding(
    bindingKey: string,
    patch: { syncEnabled?: boolean; dryRun?: boolean; title?: string; searchEnabled?: boolean },
  ): Promise<void> {
    await apiJson('/binding', {
      method: 'PATCH',
      body: JSON.stringify({ bindingKey, ...patch }),
    });
  }

  async resetBinding(bindingKey: string): Promise<ClientBinding | null> {
    const res = await apiJson<any>('/binding/reset', {
      method: 'POST',
      body: JSON.stringify({ bindingKey }),
    });
    if (res?.ok && res.binding) {
      await this.refreshBootstrap();
      await this.loadSession(res.binding.sessionId, true);
      return res.binding as ClientBinding;
    }
    return null;
  }

  async saveBot(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    const res = await apiJson<any>('/bots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res?.ok) await this.refreshBootstrap();
    return { ok: Boolean(res?.ok), error: res?.error };
  }

  async deleteBot(botId: string): Promise<void> {
    await apiJson(`/bots/${encodeURIComponent(botId)}`, { method: 'DELETE' });
    await this.refreshBootstrap();
  }

  async startBot(botId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await apiJson<any>(`/bots/${encodeURIComponent(botId)}/start`, { method: 'POST' });
    await this.refreshBootstrap();
    return { ok: Boolean(res?.ok), error: res?.error };
  }

  async stopBot(botId: string): Promise<void> {
    await apiJson(`/bots/${encodeURIComponent(botId)}/stop`, { method: 'POST' });
    await this.refreshBootstrap();
  }

  async startQrLogin(): Promise<ClientQrSession | null> {
    const res = await apiJson<any>('/qq/qr/start', { method: 'POST' });
    if (res?.qrSession) {
      this.setState((s) => ({ ...s, qrSession: res.qrSession }));
      return res.qrSession;
    }
    return null;
  }

  async cancelQrLogin(): Promise<void> {
    const res = await apiJson<any>('/qq/qr/cancel', { method: 'POST' });
    if (res?.qrSession) {
      this.setState((s) => ({ ...s, qrSession: res.qrSession }));
    }
  }

  async saveAlias(payload: {
    platform?: string;
    externalId: string;
    nickname: string;
    note?: string;
    isOwner?: boolean;
  }): Promise<void> {
    await apiJson('/aliases', { method: 'POST', body: JSON.stringify(payload) });
    await this.refreshBootstrap();
  }

  async deleteAlias(key: string): Promise<void> {
    await apiJson(`/aliases?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
    await this.refreshBootstrap();
  }

  async uploadSticker(payload: { tag: string; dataBase64: string; fileName?: string }): Promise<{
    ok: boolean; error?: string; duplicate?: boolean; warning?: string;
  }> {
    const res = await apiJson<any>('/stickers', { method: 'POST', body: JSON.stringify(payload) });
    if (res?.ok) await this.refreshBootstrap();
    return { ok: Boolean(res?.ok), error: res?.error, duplicate: res?.duplicate, warning: res?.warning };
  }

  async deleteSticker(stickerId: string): Promise<void> {
    await apiJson(`/stickers/${encodeURIComponent(stickerId)}`, { method: 'DELETE' });
    await this.refreshBootstrap();
  }

  async enqueueOutbox(payload: { sessionId: string; text: string; flushNow?: boolean }): Promise<{ ok: boolean; error?: string }> {
    const res = await apiJson<any>('/outbox/enqueue', { method: 'POST', body: JSON.stringify(payload) });
    if (payload.sessionId) await this.loadSession(payload.sessionId, true);
    return { ok: Boolean(res?.ok), error: res?.error };
  }

  async flushOutbox(sessionId?: string): Promise<void> {
    await apiJson('/outbox/flush', { method: 'POST' });
    if (sessionId) await this.loadSession(sessionId, true);
  }

  async withdrawOutbox(messageId: string, sessionId?: string): Promise<void> {
    await apiJson('/outbox/withdraw', { method: 'POST', body: JSON.stringify({ messageId }) });
    if (sessionId) await this.loadSession(sessionId, true);
  }

  async updateSettings(patch: Partial<ClientImSettings>): Promise<void> {
    const res = await apiJson<any>('/settings', { method: 'PATCH', body: JSON.stringify(patch) });
    if (res?.settings) {
      this.setState((s) => ({ ...s, settings: res.settings }));
    }
  }
}

export const imStore = new CompanionImClientStore();
