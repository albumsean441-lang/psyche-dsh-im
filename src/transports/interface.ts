/**
 * Pluggable IM Transport abstraction (`ImTransport`).
 * Phase 1 ships `QqOfficialTransport` (`@tencent-connect/qqbot-nodejs`);
 * Phase 2 can plug in `OneBotV11Transport` behind the exact same contract.
 */

import type {
  ChannelCapabilities,
  CompanionInboundEnvelope,
  ImPlatformKind,
  OutboundSegment,
} from '../types.ts';

export type TransportConnectionState = 'idle' | 'connecting' | 'connected' | 'error';

export interface TransportSendTarget {
  readonly conversationType: 'direct' | 'group';
  readonly chatId: string;
  /** Optional inbound message ID for passive reply window (does not consume proactive quota). */
  readonly passiveMsgId?: string | null;
  /** Starting msg_seq offset for deduplication within one passive msg_id. */
  readonly msgSeqOffset?: number;
  /** Number of passive replies already spent on `passiveMsgId`. */
  readonly passiveRepliesUsed?: number;
  /** A tool receipt must never turn into a proactive message or placeholder text. */
  readonly requirePassiveImage?: boolean;
  /** Whether to prefer Markdown (msg_type=2) when supported. */
  readonly preferMarkdown?: boolean;
}

export interface TransportSendResult {
  readonly ok: boolean;
  readonly providerMessageId?: string;
  /** Explicit null means the provider did not issue a quote key. */
  readonly providerQuoteId?: string | null;
  readonly usedPassiveWindow: boolean;
  readonly degradedToText?: boolean;
  readonly errorCode?: 'quota_exhausted' | 'rate_limited' | 'proactive_refused' | 'not_connected' | 'upstream_error';
  readonly errorMessage?: string;
}

export interface TransportStatusSnapshot {
  readonly botId: string;
  readonly platform: ImPlatformKind;
  readonly state: TransportConnectionState;
  readonly lastError: string | null;
  readonly lastConnectedAt: string | null;
  readonly nonMentionGroupObserved: boolean;
}

export interface ImTransport {
  readonly botId: string;
  readonly platform: ImPlatformKind;
  readonly capabilities: ChannelCapabilities;
  getStatus(): TransportStatusSnapshot;
  start(): Promise<TransportStatusSnapshot>;
  stop(): Promise<void>;
  sendGroupCommand?(group: string, replyId: string, member: string, command: string): Promise<boolean>;
  sendGroupCommandReceipt?(group: string, replyId: string, member: string, command: string):
    Promise<{sent:boolean; quote?:string}>;
  sendSegment(
    target: TransportSendTarget,
    segment: OutboundSegment,
    signal?: AbortSignal,
  ): Promise<TransportSendResult>;
  sendProactiveText(
    target: Omit<TransportSendTarget, 'passiveMsgId'>,
    text: string,
    signal?: AbortSignal,
  ): Promise<TransportSendResult>;
  /** Local arrival time, when available, includes the time already spent fetching media. */
  onInbound(listener: (envelope: CompanionInboundEnvelope, arrivedAtMs?: number) => void): () => void;
  onStatus(listener: (status: TransportStatusSnapshot) => void): () => void;
}
