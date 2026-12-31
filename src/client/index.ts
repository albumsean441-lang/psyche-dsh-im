/**
 * DeepSeek Harness Client Plugin Entry for `dsh-companion-im`.
 *
 * Registers 6 deeply coupled slots across DSH 0.2.3+:
 *   1. `sidebar.session.row.leading`        — Live QQ/Group badge on bound sessions
 *   2. `conversation.session.header.actions` — QQ sync pill, mood/energy chip, 1-click IM Right Pane trigger
 *   3. `conversation.chat.turnTail`          — Per-turn multi-bubble QQ delivery receipt
 *   4. `conversation.input.dock`             — Compact IM sync & Outbox strip above composer
 *   5. `sidebar.right.pane.tab` (+ `sidebarRightTabs`) — Deeply coupled Session-Window IM Pane
 *   6. `sidebar.panellist` + `main`          — Full-page 3-column Companion IM Workbench
 */

import * as React from 'react';
import {
  AliasesAndStickersPanel,
  CompanionImIcon,
  ImComposerBar,
  PsycheStatusCard,
  QrAndBotPanel,
  TimelineBubbleList,
  useImStore,
} from './components.ts';
import { imStore } from './store.ts';
import { SocialPanel } from './social.ts';
import { MultimodalPanel } from './media.ts';
import { SearchPanel } from './search.ts';
import { LearningPanel } from './tool-learning.ts';
import { installCompanionImStyles } from './styles.ts';

const h = React.createElement;

export const name = 'dsh-companion-im';
export const inject = ['slots'];

const PANEL_ID = 'companion-im';
const RIGHT_TAB_ID = 'dsh-companion-im';
const RIGHT_TAB_KIND = 'companion-im';

function safeGetClientService(ctx: any, serviceName: string): any {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') return ctx.get(serviceName);
  return ctx[serviceName];
}

function openRightImPane(ctx: any): void {
  try {
    const sr = safeGetClientService(ctx, 'sidebarRight');
    if (sr && typeof sr.openTab === 'function') {
      sr.openTab(RIGHT_TAB_KIND);
    }
  } catch {
    // ignore if sidebarRight not available
  }
}

// ---------- Slot 1: `sidebar.session.row.leading` ----------

export function SessionRowQqBadge(props: { readonly sessionId?: string }) {
  const state = useImStore();
  if (!props.sessionId) return null;
  const binding = state.bindings.find((b) => b.sessionId === props.sessionId);
  if (!binding) return null;
  const cls = [
    'cim-row-badge',
    binding.conversationType === 'group' ? 'cim-group' : '',
    !binding.syncEnabled ? 'cim-muted' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return h(
    'span',
    {
      className: cls,
      title: `${binding.title} · ${binding.syncEnabled ? 'QQ 同步开启' : '仅本地调试'}`,
    },
    binding.conversationType === 'group' ? '群' : 'QQ',
  );
}

// ---------- Slot 2: `conversation.session.header.actions` ----------

function makeSessionHeaderActions(ctx: any) {
  return function SessionHeaderImActions(props: { readonly sessionId?: string }) {
    const state = useImStore();
    const sessionId = props.sessionId;
    React.useEffect(() => {
      if (sessionId) void imStore.loadSession(sessionId);
    }, [sessionId]);

    if (!sessionId) return null;
    const detail = state.sessionsById[sessionId];
    const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;
    const bot = detail?.bot ?? (binding ? state.bots.find((b) => b.botId === binding.botId) ?? null : null);
    const life = detail?.companionSnapshot?.lifeState;

    return h(
      'div',
      { className: 'cim-reset cim-header-bar' },
      binding
        ? h(
            'button',
            {
              type: 'button',
              className: `cim-pill ${binding.syncEnabled ? 'cim-active' : 'cim-warn'}`,
              title: '点击切换是否将当前会话回复同步发往 QQ',
              onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled }),
            },
            h('span', {
              className: `cim-dot ${bot?.connectionState === 'connected' ? 'online' : bot?.connectionState ?? ''}`,
            }),
            binding.syncEnabled ? `${binding.conversationType === 'group' ? 'QQ群' : 'QQ'} 同步中` : 'QQ 仅本地',
          )
        : null,
      life
        ? h(
            'span',
            { className: 'cim-pill', title: `精力 ${Math.round(Number(life.energy ?? 0))}% · ${life.sleepState}` },
            `${life.moodDesc ?? '平静'} · ⚡${Math.round(Number(life.energy ?? 0))}`,
          )
        : null,
      h(
        'button',
        {
          type: 'button',
          className: 'cim-pill cim-active',
          title: '在会话右侧停靠栏打开伴侣 IM 实时气泡窗口',
          onClick: () => openRightImPane(ctx),
        },
        h(CompanionImIcon, { size: 13 }),
        '伴侣 IM',
      ),
    );
  };
}

// ---------- Slot 3: `conversation.chat.turnTail` ----------

export function TurnTailDeliveryReceipt(props: { readonly sessionId?: string; readonly turn?: any }) {
  const state = useImStore();
  const sessionId = props.sessionId;
  if (!sessionId) return null;
  const detail = state.sessionsById[sessionId];
  if (!detail || detail.timeline.length === 0) return null;

  const outboundEntries = detail.timeline.filter((e) => e.direction === 'outbound');
  if (outboundEntries.length === 0) return null;

  // Match turn by assistant text overlap if available, else show latest outbound entry on the latest turn
  let matched = null as (typeof outboundEntries)[number] | null;
  const turnItems = Array.isArray(props.turn?.items) ? props.turn.items : [];
  const turnText = turnItems
    .map((it: any) => (typeof it?.text === 'string' ? it.text : ''))
    .join('\n')
    .trim();
  if (turnText) {
    const probe = turnText.slice(0, 24);
    matched = [...outboundEntries].reverse().find((e) => e.text.includes(probe)) ?? null;
  }
  if (!matched && props.turn?.isLatest !== false && !props.turn?.next) {
    matched = outboundEntries[outboundEntries.length - 1];
  }
  if (!matched) return null;

  const deliveredCount = matched.bubbles.filter((b) => b.delivered !== false).length;
  const totalCount = matched.bubbles.length;
  const statusLabel =
    matched.status === 'interrupted'
      ? `已中断 (${deliveredCount}/${totalCount} 气泡)`
      : matched.status === 'dry_run'
        ? `试运行 (${totalCount} 气泡)`
        : matched.status === 'failed'
          ? `发送失败`
          : `IM 投递 ${deliveredCount}/${totalCount} 气泡`;

  return h(
    'details',
    { className: 'cim-reset cim-turn-tail' },
    h(
      'summary',
      null,
      h('span', { className: `cim-dot ${matched.status === 'failed' ? 'error' : 'online'}` }),
      statusLabel,
      matched.moodDesc ? h('span', { className: 'cim-tag' }, matched.moodDesc) : null,
      matched.source === 'proactive_outbox' ? h('span', { className: 'cim-tag purple' }, '主动搭话') : null,
    ),
    h(
      'div',
      { className: 'cim-turn-tail-body' },
      matched.bubbles.map((b, i) =>
        h(
          'div',
          { key: i, style: { display: 'flex', gap: 6, alignItems: 'baseline' } },
          h('span', { className: b.delivered !== false ? 'cim-tag ok' : 'cim-tag warn' }, `#${i + 1}`),
          h(
            'span',
            null,
            b.kind === 'sticker'
              ? `[表情:${b.tag ?? ''}]`
              : b.kind === 'voice'
                ? `[语音] ${b.text ?? ''}`
                : b.kind === 'image'
                  ? `[图片] ${b.text ?? ''}`
                  : b.text ?? '',
          ),
        ),
      ),
    ),
  );
}

function passiveWindowLabel(binding: {
  readonly conversationType: 'direct' | 'group';
  readonly lastPassiveMsgId: string | null;
  readonly lastPassiveMsgAt?: number | null;
  readonly lastPassiveUsedCount: number;
}): { readonly text: string; readonly fresh: boolean } {
  const max = binding.conversationType === 'group' ? 5 : 4;
  const winMs = binding.conversationType === 'group' ? 5 * 60_000 : 60 * 60_000;
  const fresh = Boolean(
    binding.lastPassiveMsgId &&
      binding.lastPassiveMsgAt &&
      Date.now() - binding.lastPassiveMsgAt < winMs &&
      binding.lastPassiveUsedCount < max,
  );
  if (fresh) {
    const left = Math.max(0, max - binding.lastPassiveUsedCount);
    return { text: `免费被动窗 ${left}/${max}`, fresh: true };
  }
  return { text: '被动窗已过期(主动配额)', fresh: false };
}

// ---------- Slot 4: `conversation.input.dock` ----------

function makeSessionInputDock(ctx: any) {
  return function SessionInputImDock(props: { readonly sessionId?: string }) {
    const state = useImStore();
    const sessionId = props.sessionId;
    if (!sessionId) return null;
    const detail = state.sessionsById[sessionId];
    const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;
    const pendingOutboxCount = detail?.companionSnapshot?.pendingOutbox?.length ?? 0;

    // Keep composer dock ultra-clean: render only when session is bound or has pending Outbox
    if (!binding && pendingOutboxCount === 0) return null;

    return h(
      'div',
      { className: 'cim-reset cim-input-dock' },
      h(
        'div',
        { className: 'cim-input-dock-left' },
        binding
          ? h(
              React.Fragment,
              null,
              h('span', { className: 'cim-tag info' }, binding.conversationType === 'group' ? 'QQ 群聊' : 'QQ 私聊'),
              h('span', { style: { fontWeight: 500 } }, binding.title),
              (() => {
                const pw = passiveWindowLabel(binding);
                return h('span', { className: `cim-tag ${pw.fresh ? 'ok' : 'warn'}` }, pw.text);
              })(),
              h('span', { className: 'cim-muted-text' }, `Preset: ${binding.presetId}`),
            )
          : null,
        pendingOutboxCount > 0
          ? h('span', { className: 'cim-tag purple' }, `待发主动搭话 ${pendingOutboxCount}`)
          : null,
      ),
      h(
        'div',
        { className: 'cim-input-dock-right' },
        binding
          ? h(
              'button',
              {
                type: 'button',
                className: 'cim-btn sm',
                onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled }),
              },
              binding.syncEnabled ? '发往 QQ：开' : '发往 QQ：关（仅本地）',
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'cim-btn sm primary',
            onClick: () => openRightImPane(ctx),
          },
          '打开气泡 IM',
        ),
      ),
    );
  };
}

// ---------- Slot 5: `sidebar.right.pane.tab` (Deeply Coupled Session-Window IM Pane) ----------

export function SessionImRightPane(props: { readonly sessionId?: string }) {
  const state = useImStore();
  const sessionId = props.sessionId ?? '';
  const [subTab, setSubTab] = React.useState<'chat' | 'psyche' | 'bind'>('chat');
  const [bindBotId, setBindBotId] = React.useState('');
  const [bindType, setBindType] = React.useState<'direct' | 'group'>('direct');
  const [bindChatId, setBindChatId] = React.useState('');
  const [bindMsg, setBindMsg] = React.useState<string | null>(null);
  const [editingTitle, setEditingTitle] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState('');

  React.useEffect(() => {
    if (sessionId) void imStore.loadSession(sessionId, true);
  }, [sessionId]);

  React.useEffect(() => {
    if (!bindBotId && state.bots.length > 0) {
      setBindBotId(state.bots[0].botId);
    }
  }, [bindBotId, state.bots]);

  const detail = sessionId ? state.sessionsById[sessionId] ?? null : null;
  const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;

  const handleBind = async () => {
    if (!sessionId || !bindBotId || !bindChatId.trim()) {
      setBindMsg('请选择机器人并输入 QQ 用户/群 OpenID');
      return;
    }
    const res = await imStore.bindSession({
      sessionId,
      botId: bindBotId,
      conversationType: bindType,
      chatId: bindChatId.trim(),
      syncEnabled: true,
    });
    setBindMsg(res.ok ? '绑定成功！现在本会话将与该 QQ 实时双向同步。' : res.error ?? '绑定失败');
    if (res.ok) setSubTab('chat');
  };

  const saveTitleRename = async () => {
    if (!binding || !titleDraft.trim()) {
      setEditingTitle(false);
      return;
    }
    await imStore.updateBinding(binding.bindingKey, { title: titleDraft.trim() });
    setEditingTitle(false);
  };

  return h(
    'div',
    { className: 'cim-reset cim-right-pane' },
    h(
      'div',
      { className: 'cim-pane-header' },
      h(
        'div',
        { className: 'cim-pane-title' },
        h(CompanionImIcon, { size: 15 }),
        editingTitle && binding
          ? h('input', {
              className: 'cim-input',
              style: { padding: '2px 6px', fontSize: 12, width: 140 },
              value: titleDraft,
              autoFocus: true,
              onChange: (e: any) => setTitleDraft(e.target.value),
              onBlur: () => void saveTitleRename(),
              onKeyDown: (e: any) => {
                if (e.key === 'Enter') void saveTitleRename();
                if (e.key === 'Escape') setEditingTitle(false);
              },
            })
          : h('span', null, binding ? binding.title : '会话伴侣 IM'),
        binding && !editingTitle
          ? h(
              'button',
              {
                type: 'button',
                className: 'cim-btn sm',
                style: { padding: '1px 5px', fontSize: 11 },
                title: '重命名此 QQ 会话/群聊（同步修改 DSH 会话标题）',
                onClick: () => {
                  setTitleDraft(binding.title);
                  setEditingTitle(true);
                },
              },
              '✏️',
            )
          : null,
        h('span', { className: `cim-dot ${state.sseConnected ? 'online' : 'connecting'}`, title: state.sseConnected ? 'SSE 实时连接中' : '重连中' }),
      ),
      binding
        ? h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: 5 } },
            (() => {
              const pw = passiveWindowLabel(binding);
              return h('span', { className: `cim-tag ${pw.fresh ? 'ok' : 'warn'}` }, pw.text);
            })(),
            h(
              'button',
              {
                type: 'button',
                className: 'cim-btn sm',
                onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled }),
              },
              binding.syncEnabled ? 'QQ同步:开' : 'QQ同步:关',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'cim-btn sm',
                title: '新建干净的 DSH 会话接管此 QQ 频道（保留 psyche-core 长期记忆）',
                onClick: () => void imStore.resetBinding(binding.bindingKey),
              },
              '🔄 重置会话',
            ),
          )
        : null,
    ),
    h(
      'div',
      { className: 'cim-subtabs' },
      h('button', { type: 'button', className: `cim-subtab ${subTab === 'chat' ? 'active' : ''}`, onClick: () => setSubTab('chat') }, '气泡聊天'),
      h('button', { type: 'button', className: `cim-subtab ${subTab === 'psyche' ? 'active' : ''}`, onClick: () => setSubTab('psyche') }, '情绪与 Outbox'),
      h('button', { type: 'button', className: `cim-subtab ${subTab === 'bind' ? 'active' : ''}`, onClick: () => setSubTab('bind') }, binding ? '绑定设置' : '绑定 QQ'),
    ),
    subTab === 'chat'
      ? h(
          React.Fragment,
          null,
          h(TimelineBubbleList, { timeline: detail?.timeline ?? [] }),
          sessionId
            ? h(ImComposerBar, {
                sessionId,
                binding,
                stickers: state.stickers,
                onSent: () => void imStore.loadSession(sessionId, true),
              })
            : null,
        )
      : subTab === 'psyche'
        ? h(
            'div',
            { style: { flex: 1, overflowY: 'auto', padding: 12 } },
            h(PsycheStatusCard, { sessionId, detail }),
          )
        : h(
            'div',
            { style: { flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 } },
            h(
              'div',
              { className: 'cim-card' },
              h('div', { className: 'cim-card-title' }, binding ? '当前会话 QQ 绑定信息' : '将当前会话绑定到 QQ 频道'),
              binding
                ? h(
                    'div',
                    { className: 'cim-muted-text' },
                    `渠道：${binding.platform} · ${binding.conversationType === 'group' ? '群聊' : '私聊'} · ChatID: ${binding.chatId} · 安全 Preset: ${binding.presetId}`,
                  )
                : h('div', { className: 'cim-muted-text' }, '手机 QQ 发来的第一条消息会自动建会话并绑定；你也可以在这里手动将当前 DSH 会话关联到指定 QQ OpenID。'),
              state.bots.length === 0
                ? h('div', { className: 'cim-muted-text', style: { color: '#fbbf24' } }, '请先在左侧边栏「伴侣 IM」工作台扫码或添加 QQ 机器人。')
                : h(
                    React.Fragment,
                    null,
                    h(
                      'select',
                      { className: 'cim-select', value: bindBotId, onChange: (e: any) => setBindBotId(e.target.value) },
                      state.bots.map((b) => h('option', { key: b.botId, value: b.botId }, `${b.name} (${b.appId})`)),
                    ),
                    h(
                      'select',
                      { className: 'cim-select', value: bindType, onChange: (e: any) => setBindType(e.target.value) },
                      h('option', { value: 'direct' }, '私聊 (C2C OpenID)'),
                      h('option', { value: 'group' }, '群聊 (Group OpenID)'),
                    ),
                    h('input', {
                      className: 'cim-input',
                      placeholder: '目标 OpenID',
                      value: bindChatId,
                      onChange: (e: any) => setBindChatId(e.target.value),
                    }),
                    h('button', { type: 'button', className: 'cim-btn primary', onClick: () => void handleBind() }, '确认绑定'),
                  ),
              bindMsg ? h('div', { className: 'cim-muted-text', style: { color: '#38bdf8' } }, bindMsg) : null,
            ),
          ),
  );
}

// ---------- Slot 6: `main` (`key: 'companion-im'`) Full-Page 3-Column IM Workbench ----------

export function CompanionImWorkbenchPage() {
  const state = useImStore();
  const [tab, setTab] = React.useState<'im' | 'bots' | 'assets' | 'media' | 'social' | 'search' | 'learning' | 'system'>('im');
  const [selectedSessionId, setSelectedSessionId] = React.useState<string>('');
  const [editingWbTitle, setEditingWbTitle] = React.useState(false);
  const [wbTitleDraft, setWbTitleDraft] = React.useState('');

  React.useEffect(() => {
    void imStore.refreshBootstrap();
    void imStore.loadPsycheOverview();
  }, []);

  React.useEffect(() => {
    if (!selectedSessionId && state.bindings.length > 0) {
      setSelectedSessionId(state.bindings[0].sessionId);
    }
  }, [selectedSessionId, state.bindings]);

  React.useEffect(() => {
    if (selectedSessionId) {
      void imStore.loadSession(selectedSessionId, true);
    }
  }, [selectedSessionId]);

  const activeDetail = selectedSessionId ? state.sessionsById[selectedSessionId] ?? null : null;
  const activeBinding =
    activeDetail?.binding ?? state.bindings.find((b) => b.sessionId === selectedSessionId) ?? null;

  return h(
    'div',
    { className: 'cim-reset cim-workbench' },
    h(
      'div',
      { className: 'cim-wb-topbar' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        h(CompanionImIcon, { size: 20 }),
        h('strong', { style: { fontSize: 15 } }, '伴侣 IM · QQ 官方接入与会话中枢'),
        h('span', { className: state.bridgeConnected ? 'cim-tag ok' : 'cim-tag warn' }, state.bridgeConnected ? `psyche-core v${state.bridgeVersion ?? ''}` : 'psyche-core 未挂载'),
        h('span', { className: state.sseConnected ? 'cim-tag info' : 'cim-tag' }, state.sseConnected ? '实时同步在线' : '离线'),
      ),
      h(
        'div',
        { className: 'cim-wb-tabs' },
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'im' ? 'primary' : ''}`, onClick: () => setTab('im') }, `实时 IM (${state.bindings.length})`),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'bots' ? 'primary' : ''}`, onClick: () => setTab('bots') }, `QQ 扫码与机器人 (${state.bots.length})`),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'assets' ? 'primary' : ''}`, onClick: () => setTab('assets') }, '表情包与别名库'),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'media' ? 'primary' : ''}`, onClick: () => setTab('media') }, '多模态'),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'search' ? 'primary' : ''}`, onClick: () => setTab('search') }, '联网搜索'),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'social' ? 'primary' : ''}`, onClick: () => setTab('social') }, '社会学习'),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'learning' ? 'primary' : ''}`, onClick: () => setTab('learning') }, '工具学习'),
        h('button', { type: 'button', className: `cim-btn sm ${tab === 'system' ? 'primary' : ''}`, onClick: () => setTab('system') }, '全局设置与健康'),
      ),
    ),

    tab === 'im'
      ? h(
          'div',
          { className: 'cim-wb-grid' },
          // Left column: Contacts & Groups
          h(
            'div',
            { className: 'cim-wb-col' },
            h(
              'div',
              { style: { padding: '10px 12px', fontSize: 12, fontWeight: 600, borderBottom: '1px solid rgba(130,145,175,0.16)', display: 'flex', justifyContent: 'space-between' } },
              h('span', null, '会话与频道列表'),
              h('button', { type: 'button', className: 'cim-btn sm', onClick: () => void imStore.refreshBootstrap() }, '刷新'),
            ),
            state.bindings.length === 0
              ? h(
                  'div',
                  { style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
                  h('div', { className: 'cim-muted-text' }, '暂无 QQ 会话。完成「QQ 扫码接入」后，私聊或群里 @机器人 即可自动出现；也可以先打开任意 DSH 会话窗口的右侧「伴侣 IM」栏体验！'),
                  h('button', { type: 'button', className: 'cim-btn primary', onClick: () => setTab('bots') }, '前往 QQ 扫码接入'),
                )
              : state.bindings.map((b) =>
                  h(
                    'div',
                    {
                      key: b.bindingKey,
                      className: `cim-contact-item ${b.sessionId === selectedSessionId ? 'active' : ''}`,
                      onClick: () => setSelectedSessionId(b.sessionId),
                    },
                    h('div', { className: 'cim-avatar' }, b.conversationType === 'group' ? '群' : 'Q'),
                    h(
                      'div',
                      { style: { flex: 1, minWidth: 0 } },
                      h('div', { style: { fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, b.title),
                      h(
                        'div',
                        { className: 'cim-muted-text', style: { display: 'flex', gap: 5, marginTop: 2 } },
                        h('span', null, b.syncEnabled ? '同步中' : '仅本地'),
                        b.dryRun ? h('span', { style: { color: '#fbbf24' } }, '试运行') : null,
                      ),
                    ),
                  ),
                ),
          ),
          // Center column: Live bubble chat + composer
          h(
            'div',
            { className: 'cim-wb-col', style: { overflow: 'hidden' } },
            h(
              'div',
              { className: 'cim-pane-header' },
              h(
                'div',
                { className: 'cim-pane-title' },
                editingWbTitle && activeBinding
                  ? h('input', {
                      className: 'cim-input',
                      style: { padding: '2px 7px', fontSize: 12.5, width: 200 },
                      value: wbTitleDraft,
                      autoFocus: true,
                      onChange: (e: any) => setWbTitleDraft(e.target.value),
                      onBlur: () => {
                        if (wbTitleDraft.trim()) {
                          void imStore.updateBinding(activeBinding.bindingKey, { title: wbTitleDraft.trim() });
                        }
                        setEditingWbTitle(false);
                      },
                      onKeyDown: (e: any) => {
                        if (e.key === 'Enter' && wbTitleDraft.trim()) {
                          void imStore.updateBinding(activeBinding.bindingKey, { title: wbTitleDraft.trim() });
                          setEditingWbTitle(false);
                        }
                        if (e.key === 'Escape') setEditingWbTitle(false);
                      },
                    })
                  : h('span', null, activeBinding ? `${activeBinding.title} (${activeBinding.presetId})` : '请选择左侧会话'),
                activeBinding && !editingWbTitle
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'cim-btn sm',
                        style: { padding: '1px 6px', fontSize: 11 },
                        title: '重命名群聊/会话',
                        onClick: () => {
                          setWbTitleDraft(activeBinding.title);
                          setEditingWbTitle(true);
                        },
                      },
                      '✏️ 改名',
                    )
                  : null,
              ),
              activeBinding
                ? h(
                    'div',
                    { style: { display: 'flex', gap: 6, alignItems: 'center' } },
                    (() => {
                      const pw = passiveWindowLabel(activeBinding);
                      return h('span', { className: `cim-tag ${pw.fresh ? 'ok' : 'warn'}` }, pw.text);
                    })(),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'cim-btn sm',
                        onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { syncEnabled: !activeBinding.syncEnabled }),
                      },
                      activeBinding.syncEnabled ? '暂停 QQ 同步' : '开启 QQ 同步',
                    ),
                    activeBinding.platform === 'qq_official' &&
                      (activeBinding.conversationType === 'group' || activeBinding.presetId === state.presets.owner)
                      ? h('button', {
                        type: 'button', className: 'cim-btn sm',
                        title: '搜索行为由「联网搜索」和 DSH 陪伴工具权限共同控制。关键词会交给 DSH 搜索服务，可能产生费用。',
                        'aria-pressed': !!activeBinding.searchEnabled,
                        onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { searchEnabled: !activeBinding.searchEnabled }),
                      }, activeBinding.searchEnabled ? '关闭联网搜索' : '开启联网搜索') : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'cim-btn sm',
                        onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { dryRun: !activeBinding.dryRun }),
                      },
                      activeBinding.dryRun ? '退出试运行' : '切换试运行',
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'cim-btn sm',
                        title: '新建干净的 DSH 会话接管此 QQ 频道（保留 psyche-core 长期记忆）',
                        onClick: () =>
                          void imStore.resetBinding(activeBinding.bindingKey).then((next) => {
                            if (next?.sessionId) setSelectedSessionId(next.sessionId);
                          }),
                      },
                      '🔄 重置会话',
                    ),
                  )
                : null,
            ),
            h(TimelineBubbleList, { timeline: activeDetail?.timeline ?? [] }),
            selectedSessionId
              ? h(ImComposerBar, {
                  sessionId: selectedSessionId,
                  binding: activeBinding,
                  stickers: state.stickers,
                  onSent: () => void imStore.loadSession(selectedSessionId, true),
                })
              : null,
          ),
          // Right column: Live psyche-core inspector + Outbox
          h(
            'div',
            { className: 'cim-wb-col cim-inspector', style: { padding: 12 } },
            h(PsycheStatusCard, { sessionId: selectedSessionId, detail: activeDetail }),
          ),
        )
      : tab === 'bots'
        ? h('div', { className: 'cim-scroll-page' }, h(QrAndBotPanel, { bots: state.bots, qrSession: state.qrSession }))
        : tab === 'search'
          ? h('div', { className: 'cim-scroll-page' }, h(SearchPanel, { dryRun: state.settings.globalDryRun }))
        : tab === 'learning'
          ? h('div',{className:'cim-scroll-page'},h(LearningPanel))
        : tab === 'social'
          ? h('div', { className: 'cim-scroll-page' }, h(SocialPanel))
        : tab === 'media'
          ? h('div', { className: 'cim-scroll-page' }, h(MultimodalPanel, { bindings: state.bindings, dryRun: state.settings.globalDryRun }))
        : tab === 'assets'
          ? h('div', { className: 'cim-scroll-page' }, h(AliasesAndStickersPanel, { aliases: state.aliases, stickers: state.stickers }))
          : h(
              'div',
              { className: 'cim-scroll-page' },
              h(
                'div',
                { className: 'cim-card' },
                h('div', { className: 'cim-card-title' }, '全局总开关与安全隔离策略'),
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 } },
                  h(
                    'label',
                    { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                    h('input', {
                      type: 'checkbox',
                      checked: state.settings.globalEnabled,
                      onChange: (e: any) => void imStore.updateSettings({ globalEnabled: Boolean(e.target.checked) }),
                    }),
                    '启用伴侣 IM 消息网关总开关',
                  ),
                  h(
                    'label',
                    { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                    h('input', {
                      type: 'checkbox',
                      checked: state.settings.globalDryRun,
                      onChange: (e: any) => void imStore.updateSettings({ globalDryRun: Boolean(e.target.checked) }),
                    }),
                    '全局试运行模式（仅在前端 IM 演练，不实际向外网 QQ 发送消息）',
                  ),
                  h(
                    'label',
                    { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                    h('input', {
                      type: 'checkbox',
                      checked: state.settings.defaultSyncDshToQq,
                      onChange: (e: any) => void imStore.updateSettings({ defaultSyncDshToQq: Boolean(e.target.checked) }),
                    }),
                    '新绑定会话默认开启「DSH 窗口 ⇄ QQ 双向同步」',
                  ),
                  h(
                    'div',
                    { className: 'cim-muted-text' },
                    `双轨安全隔离 Preset：主人私聊 → ${state.presets.owner}（完整本机工具） ｜ 群聊与非主人私聊 → ${state.presets.social}（零 Shell / 零文件系统工具）`,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'cim-card' },
                h(
                  'div',
                  { className: 'cim-card-title' },
                  'psyche-core 同源健康快照 (/api/companion/overview)',
                  h('button', { type: 'button', className: 'cim-btn sm', onClick: () => void imStore.loadPsycheOverview() }, '刷新'),
                ),
                state.psycheOverview
                  ? h(
                      'pre',
                      {
                        style: {
                          margin: 0,
                          padding: 10,
                          borderRadius: 8,
                          background: 'rgba(15, 23, 42, 0.35)',
                          fontSize: 11.5,
                          overflowX: 'auto',
                          maxHeight: 260,
                        },
                      },
                      JSON.stringify(
                        {
                          roleId: state.psycheOverview.roleId,
                          sessions: state.psycheOverview.sessions?.length ?? 0,
                          sidecar: state.psycheOverview.sidecar,
                          experiment: state.psycheOverview.experiment?.guardrailMode,
                        },
                        null,
                        2,
                      ),
                    )
                  : h('div', { className: 'cim-muted-text' }, '同源 /api/companion/overview 暂无响应或尚未启用 dsh-companion-lab。'),
              ),
            ),
  );
}

// ---------- Cordis 4 Client Plugin Entry ----------

export function apply(ctx: any): void {
  const slots = safeGetClientService(ctx, 'slots');
  if (!slots) return;

  const stopStyles = installCompanionImStyles();
  const SessionHeaderImActions = makeSessionHeaderActions(ctx);
  const SessionInputImDock = makeSessionInputDock(ctx);

  const registerAll = (): (() => void) => {
    const cleanups: Array<() => void> = [stopStyles];

    const addCleanup = (fn: unknown) => {
      if (typeof fn === 'function') cleanups.push(fn as () => void);
    };

    // 1. Left session list row leading QQ badge
    addCleanup(
      slots.inject?.('sidebar.session.row.leading', () =>
        slots.register(
          { name: 'sidebar.session.row.leading', id: 'dsh-companion-im-row-badge', order: 5 },
          SessionRowQqBadge,
        ),
      ),
    );

    // 2. Session header actions (sync toggle, mood/energy chip, 1-click right sidebar IM button)
    addCleanup(
      slots.inject?.('conversation.session.header.actions', () =>
        slots.register(
          { name: 'conversation.session.header.actions', id: 'dsh-companion-im-header', order: 20 },
          SessionHeaderImActions,
        ),
      ),
    );

    // 3. Per-turn delivery receipt under assistant turns
    addCleanup(
      slots.inject?.('conversation.chat.turnTail', () =>
        slots.register(
          {
            name: 'conversation.chat.turnTail',
            id: 'dsh-companion-im-turn-tail',
            order: 12,
            select: (p: any) => p,
          },
          TurnTailDeliveryReceipt,
        ),
      ),
    );

    // 4. Compact sync & Outbox bar docked directly above session composer
    addCleanup(
      slots.inject?.('conversation.input.dock', () =>
        slots.register(
          { name: 'conversation.input.dock', id: 'dsh-companion-im-input-dock', order: 10 },
          SessionInputImDock,
        ),
      ),
    );

    // 5. Right-sidebar session-window IM tab (`sidebarRightTabs` + `sidebar.right.pane.tab`)
    const registerRightTab = (tabsService: any) => {
      if (!tabsService || typeof tabsService.register !== 'function') return;
      try {
        addCleanup(
          tabsService.register({
            id: RIGHT_TAB_ID,
            kind: RIGHT_TAB_KIND,
            priority: 'extension',
            keepMounted: true,
            title: () => '伴侣 IM',
            guide: {
              order: 15,
              title: () => '伴侣 IM · QQ',
              description: () => '会话内实时气泡聊天、QQ 同步与情绪记忆/主动搭话状态',
            },
          }),
        );
      } catch {
        // Ignore duplicate registration in hot-reload/test environments
      }
    };

    const existingTabs = safeGetClientService(ctx, 'sidebarRightTabs');
    if (existingTabs) {
      registerRightTab(existingTabs);
    } else if (typeof ctx.inject === 'function') {
      ctx.inject(['sidebarRightTabs'], (subCtx: any) => {
        registerRightTab(safeGetClientService(subCtx, 'sidebarRightTabs'));
      });
    }

    addCleanup(
      slots.inject?.('sidebar.right.pane.tab', () =>
        slots.register(
          { name: 'sidebar.right.pane.tab', key: RIGHT_TAB_ID },
          SessionImRightPane,
        ),
      ),
    );

    // 6. Full-page Companion IM Workbench (`sidebar.panellist` + `main`)
    addCleanup(
      slots.inject?.('main', () =>
        slots.register({ name: 'main', key: PANEL_ID }, CompanionImWorkbenchPage),
      ),
    );
    addCleanup(
      slots.inject?.('sidebar.panellist', () =>
        slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 24,
            label: () => '伴侣 IM',
          },
          CompanionImIcon,
        ),
      ),
    );

    return () => {
      for (const stop of cleanups) {
        try {
          stop();
        } catch {
          // ignore
        }
      }
      imStore.stop();
    };
  };

  if (typeof ctx.effect === 'function') {
    ctx.effect(registerAll, 'dsh-companion-im client slots');
  } else {
    registerAll();
  }
}
