/**
 * Atomic JSON + JSONL persistent state store for `dsh-companion-im`.
 * Stores bot configs (with secret redaction on public reads), session bindings,
 * OpenID aliases, local sticker catalog, and per-session IM timeline journals.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { updateRoomName, type RoomName } from './room-names.ts';
import type { CompanionInboundEnvelope } from './types.ts';
import { canSendSticker, defaultMediaConfig, type MediaConfig } from './multimodal.ts';
import type {
  AliasRecord,
  ImBindingRecord,
  ImBotRecord,
  ImTimelineEntry,
  StickerRecord,
} from './types.ts';

import type { SocialRoom } from './social.ts';

export interface CompanionImPersistedState {
  version: 1;
  bots: Record<string, ImBotRecord>;
  bindings: Record<string, ImBindingRecord>;
  aliases: Record<string, AliasRecord>;
  roomNames: Record<string, RoomName>;
  stickers: Record<string, StickerRecord>;
  social?: Record<string, SocialRoom>;
  mediaConfig?: MediaConfig;
  recognition?: { day: string; used: number; seen: string[]; rejected: string[] };
  settings: {
    globalEnabled: boolean;
    globalDryRun: boolean;
    defaultSyncDshToQq: boolean;
    ttsEnabled: boolean;
    ttsEndpointUrl: string;
    ttsVoice: string;
  };
}

function defaultState(): CompanionImPersistedState {
  return {
    version: 1,
    bots: {},
    bindings: {},
    aliases: {},
    roomNames: {},
    stickers: {},
    settings: {
      globalEnabled: true,
      globalDryRun: false,
      defaultSyncDshToQq: true,
      ttsEnabled: false,
      ttsEndpointUrl: '',
      ttsVoice: 'zh-CN-XiaoxiaoNeural',
    },
  };
}

export class CompanionImStateStore {
  readonly dataDir: string;
  readonly statePath: string;
  readonly timelineDir: string;
  readonly mediaDir: string;
  readonly stickerDir: string;
  private state: CompanionImPersistedState;
  private readonly sessionToBindingKey = new Map<string, string>();
  private readonly timelineCache = new Map<string, ImTimelineEntry[]>();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.statePath = join(dataDir, 'state.json');
    this.timelineDir = join(dataDir, 'timelines');
    this.mediaDir = join(dataDir, 'media');
    this.stickerDir = join(dataDir, 'stickers');
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    mkdirSync(this.timelineDir, { recursive: true });
    mkdirSync(this.mediaDir, { recursive: true });
    mkdirSync(this.stickerDir, { recursive: true });
    this.state = this.load();
    this.rebuildIndex();
  }

  private load(): CompanionImPersistedState {
    if (!existsSync(this.statePath)) return defaultState();
    try {
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8')) as Partial<CompanionImPersistedState>;
      const base = defaultState();
      return {
        version: 1,
        bots: raw.bots && typeof raw.bots === 'object' ? raw.bots : base.bots,
        bindings: raw.bindings && typeof raw.bindings === 'object' ? raw.bindings : base.bindings,
        aliases: raw.aliases && typeof raw.aliases === 'object' ? raw.aliases : base.aliases,
        roomNames: raw.roomNames && typeof raw.roomNames === 'object' ? raw.roomNames : {},
        stickers: raw.stickers && typeof raw.stickers === 'object' ? raw.stickers : base.stickers,
        social: raw.social && typeof raw.social === 'object' ? raw.social : {},
        mediaConfig: raw.mediaConfig,
        recognition: raw.recognition,
        settings: {
          ...base.settings,
          ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
        },
      };
    } catch {
      return defaultState();
    }
  }

  private save(): void {
    mkdirSync(dirname(this.statePath), { recursive: true });
    const tmp = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, this.statePath);
  }

  private rebuildIndex(): void {
    this.sessionToBindingKey.clear();
    for (const [key, b] of Object.entries(this.state.bindings)) {
      if (b.sessionId) this.sessionToBindingKey.set(b.sessionId, key);
    }
  }

  getSettings() {
    return { ...this.state.settings };
  }

  updateSettings(patch: Partial<CompanionImPersistedState['settings']>) {
    this.state.settings = { ...this.state.settings, ...patch };
    this.save();
    return this.getSettings();
  }

  listBots(): ImBotRecord[] {
    return Object.values(this.state.bots).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  getBot(botId: string): ImBotRecord | null {
    return this.state.bots[botId] ?? null;
  }

  upsertBot(record: ImBotRecord): ImBotRecord {
    const current = this.state.bots[record.botId];
    if (current && current.appId !== record.appId) {
      for (const row of this.listBindings()) {
        if (row.botId === record.botId) this.forgetCollection(row.bindingKey);
      }
    }
    this.state.bots[record.botId] = record;
    this.save();
    return record;
  }

  deleteBot(botId: string): boolean {
    if (!this.state.bots[botId]) return false;
    delete this.state.bots[botId];
    for (const [key, b] of Object.entries(this.state.bindings)) {
      if (b.botId === botId) {
        this.forgetCollection(key);
        delete this.state.bindings[key];
      }
    }
    this.rebuildIndex();
    this.save();
    return true;
  }

  listBindings(): ImBindingRecord[] {
    return Object.values(this.state.bindings).sort((a, b) =>
      String(b.lastMessageAt ?? '').localeCompare(String(a.lastMessageAt ?? '')),
    );
  }

  getBinding(bindingKey: string): ImBindingRecord | null {
    return this.state.bindings[bindingKey] ?? null;
  }

  getBindingBySessionId(sessionId: string): ImBindingRecord | null {
    const key = this.sessionToBindingKey.get(sessionId);
    if (!key) return null;
    return this.state.bindings[key] ?? null;
  }

  findBindingByAudienceId(audienceId: string): ImBindingRecord | null {
    // Matches `im:qq:dm:<chatId>` or `im:qq:group:<chatId>`
    const parts = audienceId.split(':');
    if (parts.length >= 4 && parts[0] === 'im') {
      const convType = parts[2] === 'group' ? 'group' : 'direct';
      const chatId = parts.slice(3).join(':');
      for (const b of Object.values(this.state.bindings)) {
        if (b.conversationType === convType && b.chatId === chatId) return b;
      }
    }
    return null;
  }

  upsertBinding(record: ImBindingRecord): ImBindingRecord {
    const prev = this.getBinding(record.bindingKey);
    if (prev && prev.sessionId !== record.sessionId) this.forgetCollection(record.bindingKey);
    this.state.bindings[record.bindingKey] = record;
    this.rebuildIndex();
    this.save();
    return record;
  }

  updateBinding(
    bindingKey: string,
    patch: Partial<Omit<ImBindingRecord, 'bindingKey'>>,
  ): ImBindingRecord | null {
    const cur = this.state.bindings[bindingKey];
    if (!cur) return null;
    const next: ImBindingRecord = { ...cur, ...patch, bindingKey };
    if (cur.sessionId !== next.sessionId) this.forgetCollection(bindingKey);
    this.state.bindings[bindingKey] = next;
    this.rebuildIndex();
    this.save();
    return next;
  }

  socialRoom(key: string): SocialRoom | undefined {
    return this.state.social?.[key];
  }

  saveSocialRoom(key: string, room?: SocialRoom) {
    this.state.social ??= {};
    if (room) this.state.social[key] = room;
    else delete this.state.social[key];
    this.save();
  }

  private forgetCollection(bindingKey: string) {
    if (this.state.social) delete this.state.social[bindingKey];
    const cfg = this.state.mediaConfig;
    if (cfg) this.state.mediaConfig = { ...cfg, collectGroups: cfg.collectGroups.filter(key => key !== bindingKey) };
  }

  deleteBinding(bindingKey: string): boolean {
    if (!this.state.bindings[bindingKey]) return false;
    this.forgetCollection(bindingKey);
    delete this.state.bindings[bindingKey];
    this.rebuildIndex();
    this.save();
    return true;
  }

  roomName(bot: string, room: string, member: string): RoomName | undefined {
    return this.state.roomNames[JSON.stringify([bot, room, member])];
  }

  observeRoomName(message: CompanionInboundEnvelope) {
    const { botId, chatId } = message;
    let dirty = false;
    updateRoomName(message, id => this.roomName(botId, chatId, id), (id, row) => {
      this.state.roomNames[JSON.stringify([botId, chatId, id])] = row;
      dirty = true;
    });
    if (dirty) {
      const names = this.state.roomNames;
      const keys = Object.keys(names);
      if (keys.length > 4096) {
        for (const k of keys.sort((a, b) => names[a].at - names[b].at).slice(0, keys.length - 4096)) delete names[k];
      }
      this.save();
    }
    return this.roomName(botId, chatId, message.senderId);
  }

  listAliases(): AliasRecord[] {
    return Object.values(this.state.aliases).sort((a, b) => a.nickname.localeCompare(b.nickname));
  }

  resolveAlias(platform: string, externalId: string): AliasRecord | null {
    return this.state.aliases[`${platform}:${externalId}`] ?? null;
  }

  upsertAlias(record: AliasRecord): AliasRecord {
    this.state.aliases[record.key] = record;
    this.save();
    return record;
  }

  deleteAlias(key: string): boolean {
    if (!this.state.aliases[key]) return false;
    delete this.state.aliases[key];
    this.save();
    return true;
  }

  getMediaConfig(): MediaConfig {
    const legacy = this.state.settings;
    return { ...defaultMediaConfig(), speechUrl: legacy.ttsEndpointUrl,
      voice: legacy.ttsEndpointUrl || legacy.ttsVoice !== 'zh-CN-XiaoxiaoNeural' ? legacy.ttsVoice : '',
      ...this.state.mediaConfig };
  }

  saveMediaConfig(config: MediaConfig) {
    this.state.mediaConfig = config;
    Object.assign(this.state.settings, { ttsEnabled: config.speechEnabled, ttsEndpointUrl: config.speechUrl, ttsVoice: config.voice });
    this.save();
  }

  // Only digests survive an unsuccessful classification. Deletion also opts
  // the same file out of automatic collection, including after restarts.
  reserveRecognition(digest: string, limit: number): boolean {
    const day = new Date().toISOString().slice(0, 10);
    const prev = this.state.recognition;
    const ledger = prev?.day === day ? prev : { day, used: 0, seen: [] as string[], rejected: prev?.rejected ?? [] };
    if (ledger.used >= limit || ledger.seen.includes(digest) || ledger.rejected.includes(digest)) return false;
    ledger.used++;
    ledger.seen.push(digest);
    this.state.recognition = ledger;
    this.save();
    return true;
  }

  listStickers(): StickerRecord[] {
    return Object.values(this.state.stickers).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getSticker(stickerId: string): StickerRecord | null {
    return Object.hasOwn(this.state.stickers, stickerId) ? this.state.stickers[stickerId] : null;
  }

  findStickerByTag(tag: string, conversation?: string): StickerRecord | null {
    const needle = tag.trim().toLowerCase();
    if (!needle) return null;
    const all = this.listStickers().filter(s => canSendSticker(s, conversation));
    return all.find(s => s.tag.toLowerCase() === needle) ??
      all.find(s => s.tags?.some(t => t.toLowerCase() === needle)) ?? null;
  }

  upsertSticker(record: StickerRecord): StickerRecord {
    this.state.stickers[record.stickerId] = record;
    this.save();
    return record;
  }

  deleteSticker(stickerId: string): boolean {
    const existing = this.getSticker(stickerId);
    if (!existing) return false;
    delete this.state.stickers[stickerId];
    if (existing.digest) {
      const ledger = this.state.recognition ?? { day: '', used: 0, seen: [], rejected: [] as string[] };
      ledger.rejected = [...ledger.rejected, existing.digest].slice(-2048);
      this.state.recognition = ledger;
    }
    try {
      if (existing.localPath && existsSync(existing.localPath)) unlinkSync(existing.localPath);
    } catch {
      // ignore disk cleanup error
    }
    this.save();
    return true;
  }

  private timelineFileFor(sessionId: string): string {
    const safe = sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    return join(this.timelineDir, `${safe}.jsonl`);
  }

  getTimeline(sessionId: string, limit = 120): ImTimelineEntry[] {
    let list = this.timelineCache.get(sessionId);
    if (!list) {
      list = [];
      const file = this.timelineFileFor(sessionId);
      if (existsSync(file)) {
        const lines = readFileSync(file, 'utf8').split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            list.push(JSON.parse(trimmed) as ImTimelineEntry);
          } catch {
            // Skip malformed line
          }
        }
      }
      this.timelineCache.set(sessionId, list);
    }
    if (limit <= 0 || list.length <= limit) return [...list];
    return list.slice(list.length - limit);
  }

  appendTimeline(entry: ImTimelineEntry): ImTimelineEntry {
    const list = this.getTimeline(entry.sessionId, 0);
    list.push(entry);
    if (list.length > 500) {
      list.splice(0, list.length - 500);
    }
    this.timelineCache.set(entry.sessionId, list);
    const file = this.timelineFileFor(entry.sessionId);
    appendFileSync(file, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
    return entry;
  }

  updateTimelineEntry(
    sessionId: string,
    entryId: string,
    patch: Partial<ImTimelineEntry>,
  ): ImTimelineEntry | null {
    const list = this.getTimeline(sessionId, 0);
    const idx = list.findIndex((e) => e.id === entryId);
    if (idx < 0) return null;
    const updated: ImTimelineEntry = { ...list[idx], ...patch, id: entryId };
    list[idx] = updated;
    this.timelineCache.set(sessionId, list);
    const file = this.timelineFileFor(sessionId);
    const content = list.map((e) => JSON.stringify(e)).join('\n') + '\n';
    writeFileSync(file, content, { encoding: 'utf8', mode: 0o600 });
    return updated;
  }
}
