/**
 * Shared types for `dsh-companion-im` aligned with CompanionBridgeContract v1.
 */

export const COMPANION_BRIDGE_CONTRACT_VERSION = 1 as const;
export const PSYCHE_COMPANION_SERVICE_KEY = 'psycheCompanion' as const;
export const GLOBAL_BRIDGE_SYMBOL = Symbol.for('psyche.companion.bridge.v1');

export type ImPlatformKind = 'qq_official' | 'onebot_v11' | 'local_im' | 'custom';

export interface ChannelCapabilities {
  readonly platform: ImPlatformKind;
  readonly maxPassiveBubblesPrivate: number;
  readonly maxPassiveBubblesGroup: number;
  readonly passiveWindowPrivateMs: number;
  readonly passiveWindowGroupMs: number;
  readonly supportsMarkdown: boolean;
  readonly supportsImage: boolean;
  readonly supportsVoiceSilk: boolean;
  readonly supportsVoiceAudio: boolean;
  readonly supportsFile: boolean;
  readonly supportsProactive: boolean;
  readonly supportsNonMentionGroup: boolean;
  readonly supportsTypingIndicator: boolean;
  readonly supportsQuoteReply: boolean;
}

export const QQ_OFFICIAL_CAPABILITIES: ChannelCapabilities = Object.freeze({
  platform: 'qq_official',
  maxPassiveBubblesPrivate: 4,
  maxPassiveBubblesGroup: 5,
  passiveWindowPrivateMs: 60 * 60_000,
  passiveWindowGroupMs: 5 * 60_000,
  supportsMarkdown: true,
  supportsImage: true,
  supportsVoiceSilk: true,
  supportsVoiceAudio: false,
  supportsFile: true,
  supportsProactive: true,
  supportsNonMentionGroup: false,
  supportsTypingIndicator: true,
  supportsQuoteReply: true,
});

export interface InboundMediaAttachment {
  readonly kind: 'image' | 'audio' | 'video' | 'file';
  readonly fileName?: string;
  readonly mimeType?: string;
  readonly sizeBytes?: number;
  readonly localPath?: string;
  readonly url?: string;
  readonly asrText?: string;
}

export type DisplayNameSource = 'manual' | 'self' | 'card' | 'peers' | 'account' | 'fallback';

/** Optional narrowing of background material for a spontaneous social turn. */
export type AmbientFocus = 'current' | 'same_speaker' | 'discussion';

/** Ephemeral local context, oldest first. 0 = delivered assistant, 1 = current
 * speaker, 2+ = other participants. These ordinals are never identity evidence. */
export interface GroupHistoryTurn {
  readonly speaker: number;
  readonly ageMs: number;
  readonly text: string;
  readonly image: boolean;
  readonly toPeer?: boolean;
  readonly service?: boolean;
  /** Admitted for processing, not a delivery receipt. */
  readonly entered?: boolean;
}

/** Transient QQ evidence. Never forward message text or quote content. */
export interface GroupInteraction {
  readonly sessionId: string;
  readonly roomLabel?: string;
  readonly botId: string;
  readonly chatId: string;
  readonly eventId: string;
  readonly atMs: number;
  readonly sender: { id: string; name?: string };
  readonly targets: readonly { id: string; name?: string; kind: 'mention' | 'reply' }[];
}

export interface CompanionInboundEnvelope {
  readonly platform: ImPlatformKind;
  readonly botId: string;
  readonly chatId: string;
  readonly conversationType: 'direct' | 'group';
  readonly senderId: string;
  readonly senderName?: string;
  readonly senderNameSource?: DisplayNameSource;
  readonly groupCardPresent?: boolean;
  readonly addressedMember?: { readonly id: string; readonly name: string };
  readonly canAskGroupTerm?: boolean;
  readonly conversationTitle?: string;
  readonly messageId?: string;
  /** QQ msgIdx is the key for refMsgIdx. It differs from the passive reply messageId. */
  readonly messageIndex?: string;
  readonly text: string;
  readonly directMentioned: boolean;
  readonly mentionsOtherOnly?: boolean;
  /** A separate peer mention without text, quotes, files or @all. */
  readonly peerMentionOnly?: boolean;
  readonly isOwner?: boolean;
  readonly isThirdPartyBot?: boolean;
  /** Transport-only evidence. Never derive authorization from displayed names or text. */
  readonly qqEvent?: {
    readonly authorBot?: boolean;
    readonly peers?: readonly { id: string; name?: string; bot: boolean; needsWitness: boolean }[];
    readonly selfOnly: boolean;
    readonly otherMember?: string;
    readonly otherBot?: boolean;
    readonly conflictingMention?: boolean;
    readonly body: string;
    readonly time: number;
  };
  readonly replyToMessageId?: string;
  readonly replyToText?: string;
  readonly replyImages?: readonly InboundMediaAttachment[];
  readonly attachments?: readonly InboundMediaAttachment[];
  readonly receivedAtIso?: string;
}

export type OutboundSegment =
  | {
      readonly kind: 'text';
      readonly index: number;
      readonly text: string;
      readonly delayMs: number;
      readonly quoteMessageId?: string | null;
    }
  | {
      readonly kind: 'image';
      readonly index: number;
      readonly localPath?: string;
      readonly url?: string;
      readonly mimeType?: string;
      readonly alt?: string;
      readonly delayMs: number;
    }
  | {
      readonly kind: 'sticker';
      readonly index: number;
      readonly stickerId?: string;
      readonly tag: string;
      readonly localPath?: string;
      readonly url?: string;
      readonly delayMs: number;
    }
  | {
      readonly kind: 'voice';
      readonly index: number;
      readonly text: string;
      readonly localPath?: string;
      readonly audioBase64?: string;
      readonly mimeType?: string;
      readonly voiceId?: string;
      readonly emotion?: string;
      readonly textAlreadySent?: boolean;
      readonly delayMs: number;
    }
  | {
      readonly kind: 'file';
      readonly index: number;
      readonly localPath: string;
      readonly fileName?: string;
      readonly mimeType?: string;
      readonly delayMs: number;
    };

export interface RichDeliveryPlan {
  readonly contractVersion: 1;
  readonly planId: string;
  readonly sessionId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly fieldType: 'public_group' | 'private_dm' | 'session_isolated';
  readonly sanitizedText: string;
  readonly segments: readonly OutboundSegment[];
  readonly totalDelayMs: number;
  readonly pacingFactor: number;
  readonly cappedByChannelBudget: boolean;
  readonly originalSegmentCount: number;
  readonly energy: number;
  readonly sleepState: 'awake' | 'sleeping' | 'paused_wake';
  readonly moodDesc: string;
  readonly createdAtIso: string;
}

export interface DeliveryReceiptReport {
  readonly deliveryMode?: 'external' | 'local' | 'dry_run';
  readonly planId?: string;
  readonly sessionId: string;
  readonly chatId?: string;
  readonly deliveredCount: number;
  readonly totalCount: number;
  readonly interrupted: boolean;
  readonly outcomeCode: string;
  readonly providerMessageIds?: readonly string[];
  /** Quote keys can be distinct from passive message IDs. [] means unavailable. */
  readonly providerQuoteIds?: readonly string[];
  readonly failedReason?: string | null;
  readonly settledAtIso?: string;
}

export interface ProactiveOutboxEnvelope {
  readonly messageId: string;
  readonly roleId: string;
  readonly audienceId: string;
  readonly targetSessionId: string | null;
  readonly producerKind: string;
  readonly text: string;
  readonly metadataJson: string;
  readonly createdAt: string;
  readonly expiresAt: string | null;
  readonly followupTopic: string | null;
}

export interface PsycheCompanionBridgeLike {
  /** Snapshot for comparison only. Actual calls must pass the DSH pipeline again. */
  inspectImTool?(agent: object, name: string, captured?: object): {
    fingerprint: string; scope: string; kind: string; allowed: boolean;
  } | undefined;
  recordGroupInteraction?(event: GroupInteraction): boolean;
  readonly supportsOutboxDryRun?: true;
  readonly contractVersion: 1;
  readonly pluginVersion: string;
  ensureImScopeBound(sessionId: string, envelope: CompanionInboundEnvelope, nowIso?: string): any;
  evaluateInbound(params: {
    readonly sessionId: string;
    readonly envelope: CompanionInboundEnvelope;
    readonly recentTurns?: readonly string[];
    readonly groupHistory?: readonly GroupHistoryTurn[];
    readonly nowIso?: string;
  }): Promise<{
    readonly shouldEnter: boolean;
    readonly skipReason: string | null;
    readonly fieldType: 'public_group' | 'private_dm' | 'session_isolated';
    readonly directMentioned: boolean;
    readonly harassmentVerdict: string;
    readonly willingnessScore: number | null;
    readonly ambientFocus?: AmbientFocus;
    readonly decisionBackend: string | null;
    readonly debouncePolicy: {
      readonly enabled: boolean;
      readonly minMs: number;
      readonly maxMs: number;
      readonly totalCeilingMs: number;
      readonly maxMergedChars: number;
    };
  }>;
  /** Non-consuming check before a tool sends an in-turn media receipt. */
  isTurnSilent?(sessionId: string, turn: number): boolean;
  consumeSilence?(sessionId: string, turn: number): boolean;
  /** In-process only. Reserve a same-speaker continuation until DSH records its user message. */
  tryJoinGroupTurn?(sessionId: string, turn: number, chatId: string, senderId: string, messageId: string): boolean;
  releaseGroupInput?(sessionId: string, messageId: string): void;
  debounceDelay?(input: {
    group: boolean;
    parts: readonly string[];
    elapsedMs: number;
    lastHasImage?: boolean;
    directMentioned?: boolean;
  }): Promise<number>;
  planOutbound(params: {
    readonly turnNo?: number;
    readonly sessionId: string;
    readonly rawText: string;
    readonly exitIntentActive?: boolean;
    readonly hasExecutionReceipt?: boolean;
    readonly capabilities?: Partial<ChannelCapabilities>;
    readonly nowIso?: string;
  }): RichDeliveryPlan;
  settleDelivery(report: DeliveryReceiptReport): void;
  noteSessionReset?(sessionId: string): void;
  registerImConnectionProbe?(probe: () => boolean): () => void;
  manageGroupTrial?(sessionId: string, request: Record<string, unknown>): unknown;
  setOutboxTransport(
    transport: ((receipt: ProactiveOutboxEnvelope) => Promise<'sent' | 'dry_run' | 'waiting' | 'channel_ignored' | 'channel_gone'>) | null,
    options?: {reportsDryRun:true},
  ): () => void;
  flushOutbox(): Promise<number>;
  enqueueProactiveTest(params: {
    readonly roleId?: string;
    readonly audienceId: string;
    readonly targetSessionId?: string | null;
    readonly text: string;
    readonly producerKind?: string;
  }): ProactiveOutboxEnvelope;
  withdrawOutbox(messageId: string): boolean;
  getSessionSnapshot(sessionId: string, nowIso?: string): any;
  subscribeEvents(listener: (event: any) => void): () => void;
  listSessions(): readonly {
    readonly sessionId: string;
    readonly roleId: string;
    readonly audienceId: string;
    readonly lastActiveAt: string;
  }[];
}

export interface ImBotRecord {
  readonly botId: string;
  readonly name: string;
  readonly platform: ImPlatformKind;
  readonly enabled: boolean;
  readonly dryRun: boolean;
  readonly appId: string;
  /** Stored only on disk, NEVER returned verbatim to frontend responses. */
  readonly appSecret: string;
  readonly ownerOpenid: string;
  readonly groupPolicy: 'mention_only' | 'allow_interject';
  readonly markdownEnabled: boolean;
  readonly allowProactive: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublicImBotRecord extends Omit<ImBotRecord, 'appSecret'> {
  readonly appSecretSet: boolean;
  readonly connectionState: 'idle' | 'connecting' | 'connected' | 'error';
  readonly lastError: string | null;
  readonly lastConnectedAt: string | null;
  readonly nonMentionGroupObserved: boolean;
}

export interface ImBindingRecord {
  readonly bindingKey: string; // `${botId}:${conversationType}:${chatId}`
  readonly botId: string;
  readonly platform: ImPlatformKind;
  readonly conversationType: 'direct' | 'group';
  readonly chatId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly syncEnabled: boolean;
  readonly searchEnabled?: boolean;
  readonly searchRule?: import('./search-config.ts').SearchRule;
  readonly dryRun: boolean;
  readonly presetId: string;
  readonly nonMentionObserved: boolean;
  readonly lastPassiveMsgId: string | null;
  readonly lastPassiveMsgAt: number | null;
  readonly lastPassiveUsedCount: number;
  readonly lastMessageAt: string | null;
  readonly unreadCount: number;
}

export interface AliasRecord {
  readonly key: string; // `${platform}:${externalId}`
  readonly platform: ImPlatformKind;
  readonly externalId: string;
  readonly nickname: string;
  readonly note: string;
  readonly isOwner: boolean;
  readonly updatedAt: string;
}

export interface StickerRecord {
  readonly stickerId: string;
  readonly tags?: readonly string[];
  readonly source?: 'upload' | 'group';
  readonly status?: 'ready' | 'pending';
  readonly confidence?: number;
  readonly digest?: string;
  readonly edited?: boolean;
  readonly tag: string;
  readonly fileName: string;
  readonly localPath: string;
  readonly mimeType: string;
  readonly createdAt: string;
}

export interface TimelineBubble {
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

export interface ImTimelineEntry {
  readonly deliveredAtIso?: string;
  readonly isThirdPartyBot?: boolean;
  readonly addressedElsewhere?: boolean;
  readonly id: string;
  readonly messageIndex?: string;
  readonly sessionId: string;
  readonly bindingKey: string | null;
  readonly direction: 'inbound' | 'outbound' | 'system';
  readonly source: 'qq_official' | 'onebot_v11' | 'dsh_web' | 'proactive_outbox' | 'local_debug' | 'public_search' | 'tool_reply';
  readonly senderId: string;
  readonly senderName: string;
  readonly senderNameSource?: DisplayNameSource;
  readonly groupCardPresent?: boolean;
  readonly conversationType: 'direct' | 'group';
  readonly directMentioned?: boolean;
  readonly text: string;
  readonly bubbles: readonly TimelineBubble[];
  readonly status: 'pending' | 'sent' | 'interrupted' | 'skipped' | 'dry_run' | 'failed';
  readonly skipReason?: string | null;
  readonly errorText?: string | null;
  readonly planId?: string | null;
  readonly moodDesc?: string | null;
  readonly createdAt: string;
}

export interface CompanionImPluginConfig {
  readonly dataDir: string;
  readonly workspaceDir: string;
  readonly ownerPresetId: string;
  readonly socialPresetId: string;
}
