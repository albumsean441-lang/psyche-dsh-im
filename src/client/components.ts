/**
 * Rich interactive React components for `dsh-companion-im` (zero external UI dependencies).
 * Shared across the session-window right-sidebar IM pane and the full-page IM workbench.
 */

import * as React from 'react';
import { canSendSticker } from '../multimodal.ts';
import { StickerGallery } from './media.ts';
import { GroupAudit } from './group-audit.ts';
import {
  imStore,
  type ClientAlias,
  type ClientBinding,
  type ClientBot,
  type ClientQrSession,
  type ClientSessionDetail,
  type ClientSticker,
  type ClientTimelineEntry,
} from './store.ts';

const h = React.createElement;

export function useImStore() {
  return React.useSyncExternalStore(
    imStore.subscribe,
    imStore.getSnapshot,
    imStore.getSnapshot,
  );
}

export function CompanionImIcon(props: { size?: number; active?: boolean }) {
  const size = props.size ?? 18;
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', {
      d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
    }),
    h('circle', { cx: '9.5', cy: '11.5', r: '0.9', fill: 'currentColor' }),
    h('circle', { cx: '14.5', cy: '11.5', r: '0.9', fill: 'currentColor' }),
  );
}

function formatTime(iso?: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

function statusBadge(entry: ClientTimelineEntry) {
  if (entry.source === 'proactive_outbox') {
    if (entry.status==='dry_run') return h('span',{className:'cim-tag info'},'主动搭话 · 试运行');
    if (entry.status==='failed') return h('span',{className:'cim-tag err'},'主动搭话 · 发送失败');
    return h('span', { className: 'cim-tag purple' }, '主动搭话');
  }
  if (entry.status === 'skipped') {
    return h('span', { className: 'cim-tag' }, `已静默(${entry.skipReason ?? '门控'})`);
  }
  if (entry.status === 'interrupted') {
    return h('span', { className: 'cim-tag warn' }, '插话截断');
  }
  if (entry.status === 'dry_run') {
    return h('span', { className: 'cim-tag info' }, '试运行');
  }
  if (entry.status === 'failed') {
    return h('span', { className: 'cim-tag err', title: entry.errorText ?? '' }, '发送失败');
  }
  if (entry.status === 'pending') {
    return h('span', { className: 'cim-tag info' }, '分条发送中…');
  }
  if (entry.source === 'dsh_web') {
    return h('span', { className: 'cim-tag' }, 'DSH');
  }
  return null;
}

export function TimelineBubbleList(props: {
  readonly timeline: readonly ClientTimelineEntry[];
  readonly emptyHint?: string;
}) {
  const endRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [props.timeline.length]);

  if (!props.timeline.length) {
    return h(
      'div',
      { className: 'cim-chat-stream', style: { justifyContent: 'center', alignItems: 'center', opacity: 0.72 } },
      h('div', { style: { textAlign: 'center', maxWidth: 260, fontSize: 12.5 } }, props.emptyHint ?? '还没有消息记录。在下方发送消息或等待 QQ 入站即可实时看到气泡流。'),
    );
  }

  return h(
    'div',
    { className: 'cim-chat-stream' },
    props.timeline.map((entry) => {
      const rowCls = [
        'cim-msg-row',
        entry.direction === 'outbound' ? 'outbound' : 'inbound',
        entry.source === 'proactive_outbox' ? 'proactive' : '',
        entry.status === 'skipped' ? 'skipped' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const avatarChar = (entry.senderName || (entry.direction === 'outbound' ? '伴' : '友')).slice(0, 1);

      return h(
        'div',
        { key: entry.id, className: rowCls },
        h('div', { className: 'cim-avatar', title: entry.senderName }, avatarChar),
        h(
          'div',
          { className: 'cim-msg-col' },
          h(
            'div',
            { className: 'cim-msg-meta' },
            h('span', { title: entry.senderNameSource ? ({
              manual: '手动别名', self: '本人指定的称呼', card: '本群名片', peers: '本群多位成员的共同称呼',
              account: '账号昵称', fallback: '未收到昵称',
            })[entry.senderNameSource] + (entry.groupCardPresent ? ' · 本条收到 QQ 群名片' : '') : undefined }, entry.senderName),
            h('span', null, formatTime(entry.createdAt)),
            entry.moodDesc ? h('span', { className: 'cim-tag' }, entry.moodDesc) : null,
            statusBadge(entry),
          ),
          entry.bubbles.map((b, idx) => {
            if (b.kind === 'image' || b.kind === 'sticker') {
              return h(
                'div',
                { key: idx, className: 'cim-bubble', style: { padding: 6 } },
                b.assetUrl
                  ? h('img', {
                      className: 'cim-bubble-img',
                      src: b.assetUrl,
                      alt: b.tag ?? b.text ?? '图片',
                    })
                  : h('span', null, b.kind === 'sticker' ? `[表情:${b.tag ?? ''}]` : '[图片]'),
                b.tag ? h('div', { className: 'cim-muted-text', style: { marginTop: 3 } }, `#${b.tag}`) : null,
              );
            }
            if (b.kind === 'voice') {
              return h(
                'div',
                { key: idx, className: 'cim-bubble cim-bubble-voice' },
                h('span', null, '🎙️'),
                b.assetUrl
                  ? h('audio', { controls: true, src: b.assetUrl, style: { height: 28, maxWidth: 180 } })
                  : h('span', null, b.text || '[语音消息]'),
              );
            }
            if (b.kind === 'file') {
              return h(
                'div',
                { key: idx, className: 'cim-bubble' },
                b.assetUrl
                  ? h('a', { href: b.assetUrl, target: '_blank', rel: 'noreferrer', style: { color: '#38bdf8' } }, `📎 ${b.fileName ?? '文件'}`)
                  : `📎 ${b.fileName ?? '文件'}`,
              );
            }
            return h(
              'div',
              {
                key: idx,
                className: 'cim-bubble',
                style: b.delivered === false ? { opacity: 0.65 } : undefined,
              },
              b.text ?? '',
            );
          }),
          entry.errorText
            ? h('div', { style: { fontSize: 11, color: entry.status === 'sent' ? 'inherit' : '#f87171' } }, entry.errorText)
            : null,
        ),
      );
    }),
    h('div', { ref: endRef }),
  );
}

export function ImComposerBar(props: {
  readonly sessionId: string;
  readonly binding: ClientBinding | null;
  readonly stickers: readonly ClientSticker[];
  readonly onSent?: () => void;
}) {
  const [text, setText] = React.useState('');
  const [mode, setMode] = React.useState<'to_agent' | 'direct_qq' | 'simulate_inbound'>('to_agent');
  const [deliverToQq, setDeliverToQq] = React.useState(Boolean(props.binding?.syncEnabled));
  const [showStickers, setShowStickers] = React.useState(false);
  const available = props.stickers.filter(sticker => canSendSticker(sticker, props.binding?.conversationType));
  const [sending, setSending] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setDeliverToQq(Boolean(props.binding?.syncEnabled));
  }, [props.binding?.bindingKey, props.binding?.syncEnabled]);

  const doSend = async (extra?: { stickerId?: string; imageBase64?: string; imageName?: string }) => {
    if (sending) return;
    if (!text.trim() && !extra?.stickerId && !extra?.imageBase64) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await imStore.sendMessage({
        sessionId: props.sessionId,
        text: text.trim() || undefined,
        mode,
        deliverToQq,
        ...extra,
      });
      if (res.ok) {
        setText('');
        setShowStickers(false);
        if (res.error) setNotice(res.error);
        props.onSent?.();
      } else {
        setNotice(res.error ?? '发送失败');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const handleImagePick = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (dataUrl) {
        void doSend({ imageBase64: dataUrl, imageName: file.name });
      }
    };
    reader.readAsDataURL(file);
  };

  return h(
    'div',
    { className: 'cim-composer' },
    showStickers
      ? h(
          'div',
          { className: 'cim-card', style: { padding: 8, maxHeight: 150, overflowY: 'auto' } },
          available.length === 0
            ? h('div', { className: 'cim-muted-text' }, '表情库为空，请在「伴侣 IM 工作台 → 表情包库」上传常用表情。')
            : h(
                'div',
                { className: 'cim-sticker-grid' },
                available.map((stk) =>
                  h(
                    'button',
                    {
                      key: stk.stickerId,
                      type: 'button',
                      className: 'cim-sticker-tile',
                      onClick: () => void doSend({ stickerId: stk.stickerId }),
                      title: `发送表情 #${stk.tag}`,
                    },
                    h('img', { src: stk.assetUrl, alt: stk.tag }),
                    h('span', { style: { fontSize: 10.5 } }, stk.tag),
                  ),
                ),
              ),
        )
      : null,
    h(
      'div',
      { className: 'cim-composer-tools' },
      h(
        'div',
        { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
        h(
          'select',
          {
            className: 'cim-select',
            value: mode,
            onChange: (e: any) => setMode(e.target.value),
            style: { padding: '3px 7px', fontSize: 11.5 },
          },
          h('option', { value: 'to_agent' }, '发给 AI (联动对话)'),
          props.binding ? h('option', { value: 'direct_qq' }, '人工直发 QQ') : null,
          h('option', { value: 'simulate_inbound' }, '模拟 QQ 入站测试'),
        ),
        props.binding && mode === 'to_agent'
          ? h(
              'label',
              { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                checked: deliverToQq,
                onChange: (e: any) => setDeliverToQq(Boolean(e.target.checked)),
              }),
              'AI 回复同步到 QQ',
            )
          : null,
      ),
      h(
        'div',
        { style: { display: 'flex', gap: 5 } },
        h(
          'button',
          {
            type: 'button',
            className: 'cim-btn sm',
            onClick: () => setShowStickers((v) => !v),
          },
          '😊 表情',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'cim-btn sm',
            onClick: () => fileInputRef.current?.click(),
          },
          '🖼️ 发图',
        ),
        h('input', {
          ref: fileInputRef,
          type: 'file',
          accept: 'image/*',
          style: { display: 'none' },
          onChange: handleImagePick,
        }),
      ),
    ),
    h(
      'div',
      { className: 'cim-composer-row' },
      h('textarea', {
        className: 'cim-textarea',
        rows: 2,
        placeholder:
          mode === 'direct_qq'
            ? '以人工身份直接发到 QQ（不唤醒 AI）…'
            : mode === 'simulate_inbound'
              ? '模拟一条 QQ 消息走防抖与门控流程…'
              : '直接在这里和伴侣聊天（Enter 发送，Shift+Enter 换行）…',
        value: text,
        onChange: (e: any) => setText(e.target.value),
        onKeyDown: (e: any) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void doSend();
          }
        },
      }),
      h(
        'button',
        {
          type: 'button',
          className: 'cim-btn primary',
          disabled: sending || !text.trim(),
          onClick: () => void doSend(),
        },
        sending ? '发送中' : '发送',
      ),
    ),
    notice ? h('div', { className: 'cim-muted-text', style: { color: '#fbbf24' } }, notice) : null,
  );
}

function GroupTrialPanel({ sessionId,detail }: { sessionId: string; detail:ClientSessionDetail }) {
  const [layer, setLayer] = React.useState('audience');
  const [view, setView] = React.useState<any>(null);
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [hours, setHours] = React.useState(1);
  const [adaptive, setAdaptive] = React.useState(false);
  const [reserveMode, setReserveMode] = React.useState('off');
  const [reserveCount, setReserveCount] = React.useState('4');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const reset = () => { setMessage(''); setView((v: any) => v && { ...v, token: null }); };
  const submit = async (action: string, target = layer) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const rule = Object.fromEntries(Object.entries(draft).map(([key, value]) =>
        [key, value.trim() ? Number(value) : null]));
      const result = await imStore.groupTrial(sessionId, {
        action, layer: target, rule, hours, adaptive, token: view?.token,
        revision: action === 'schedule' ? view?.reserveRevision : view?.revision,
        reserve: action === 'schedule' ? { mode: reserveMode, count: Number(reserveCount) } : undefined,
      });
      setView(result);
      if (action !== 'preview') {
        setAdaptive(false);
        setReserveMode(result.effective.reserve?.mode ?? 'off');
        setReserveCount(String(result.effective.reserve?.count ?? 4));
        setDraft(Object.fromEntries(['threshold', 'daily', 'interval'].map(k => [k, String(result.effective[k])])));
      }
      if (action === 'apply') setMessage('已生效，到期自动恢复继承。');
      if (action === 'rollback') setMessage('已撤销，当前规则已刷新。');
      if (action === 'schedule') setMessage('已保存本群的晚间预留设置。');
    } catch (err) {
      reset();
      setMessage(err instanceof Error ? err.message : '操作失败，请刷新');
    } finally { setBusy(false); }
  };
  const button = (label: string, action: string, primary = false) =>
    h('button', { type: 'button', className: 'cim-btn sm' + (primary ? ' primary' : ''),
      disabled: busy, onClick: () => void submit(action) }, label);
  const sources: Record<string, string> = {
    global: '全局', audience: '本群试验', session: '会话试验', config_role: '角色',
    config_field: '场域', config_audience: '群聊', config_session: '会话', config_installation: '安装配置',
  };
  return h('div', { className: 'cim-card', style: { display: 'grid', gap: 9, fontSize: 12, lineHeight: 1.6 } },
    h('div', { className: 'cim-card-title' }, '群聊插话规则', button(view ? '刷新' : '查看与试调', 'inspect')),
    message && h('div', { role: 'status' }, message),
    view && h(React.Fragment, null,
      h('div', null, '生效来源 · ' + (sources[view.source] ?? view.source),
        h('div', null, `阈值 ${view.effective.threshold}　已用 ${view.used}/${view.effective.daily} 次　间隔 ${view.effective.interval} 秒`)),
      view.admissions && h(GroupAudit,{key:layer,audit:view.admissions,detail}),
      !!view.legacyAccepted && h('div',{className:'cim-muted-text'},'最近评分中有 '+view.legacyAccepted+' 条仅有旧版生成记录，未计入放行明细。'),
      !!view.locked && h('div',{className:'cim-muted-text'},'有 '+view.locked+' 条明确否决，不受阈值试调影响。'),
      layer === 'audience' && view.window && h('fieldset', { disabled: busy, style: { display: 'grid', gap: 6, minWidth: 0 } },
        h('legend', null, '本群晚间预留 · 持续生效'),
        h('div', null, '北京时间 08 点重置，20 点释放预留。总额不变，直接回复不占用。仅观察时照常发言。'),
        h('select', { className: 'cim-select', value: reserveMode, 'aria-label': '晚间预留模式',
          onChange: (e: any) => { reset(); setReserveMode(e.target.value); } },
          h('option', { value: 'off' }, '关闭'), h('option', { value: 'observe' }, '仅观察'),
          h('option', { value: 'enforce' }, '启用分时额度')),
        reserveMode !== 'off' && h('label', null, '预留次数',
          h('input', { className: 'cim-input', type: 'number', min: 1, max: 199, step: 1, value: reserveCount,
            onChange: (e: any) => { reset(); setReserveCount(e.target.value); } })),
        h('div', { className: 'cim-muted-text' },
          `当前可用 ${view.window.available} 次。近 100 条跳过中，预留拦截 ${view.skips.reserved} 次，额度抽查 ${view.sampled} 次，本地规则达到回复线 ${view.above} 次。`),
        view.evening && h('div', { className: 'cim-muted-text' }, view.evening.sampled
          ? `近 7 天 20–24 点，满足其他条件但额度用尽的 ${view.evening.sampled} 条消息中，本地规则有 ${view.evening.above} 条达到回复线。`
          : '近 7 天没有晚间补评样本。仅观察或启用后，20–24 点额度用尽时会在本地补评。'),
        button('保存本群预留设置', 'schedule')),
      view.quotes && h('div', { className: 'cim-muted-text' },
        `含点名回复在内，近 ${view.quotes.delivered} 次完整投送，原发言者引用确认 ${view.quotes.confirmed} 次，纠正 ${view.quotes.corrected} 次。`),
      view.failures && h('details', null,
        h('summary', null, `近 ${view.scoredAccepted + view.scoredSkipped} 次插话评分中，HTTP 分类器回退 ${Object.values(view.failures as Record<string, number>).reduce((n, v) => n + v, 0)} 次`),
        h('div', { className: 'cim-muted-text' },
          `配置 ${view.failures.configuration}　超时 ${view.failures.timeout}　网络 ${view.failures.network}　HTTP 状态 ${view.failures.http}　响应格式 ${view.failures.invalid_json}　缺少分数 ${view.failures.missing_score}`)),
      h('select', { className: 'cim-select', value: layer, disabled: busy, 'aria-label': '试验范围',
        onChange: (e: any) => { setLayer(e.target.value); setView(null); void submit('inspect', e.target.value); } },
        h('option', { value: 'audience' }, '整个群聊'), h('option', { value: 'session' }, '仅此会话')),
      h('div', { className: 'cim-muted-text' },
        `Core 最近 100 次跳过中，决策 ${view.skips.decision}，额度 ${view.skips.daily}，间隔 ${view.skips.interval}，其他 ${view.skips.other}。每日额度按群共享，UTC 零点重置。`),
      view.suggested > 0 && h('div', null, view.adjustment > 0 ? '负反馈较多，已临时提高阈值 0.05。' : '负反馈较多，建议试着将阈值提高 0.05。'),
      view.until ? h(React.Fragment, null,
        h('div', null, '试验到期时间 ' + new Date(view.until).toLocaleString()),
        view.shadowed && h('div', null, '此会话的规则优先于群聊试验。'),
        button('撤销本层试验', 'rollback'))
      : view.shadowed ? h('div', null, '当前会话已有优先试验，请切到「仅此会话」查看。')
      : h(React.Fragment, null,
        ...[['threshold', '插话阈值', 0, 1, 0.05], ['daily', '每日上限', 1, 200, 1], ['interval', '最短间隔（秒）', 1, 3600, 1]]
          .map(([key, label, min, max, step]) => h('label', { key, style: { display: 'grid', gridTemplateColumns: '1fr 86px', alignItems: 'center' } },
            label, h('input', { type: 'number', className: 'cim-input', min, max, step, disabled: busy,
              value: draft[String(key)] ?? '', onChange: (e: any) => { reset(); setDraft({ ...draft, [String(key)]: e.target.value }); } }))),
        h('select', { className: 'cim-select', value: hours, disabled: busy, 'aria-label': '试验时长',
          onChange: (e: any) => { reset(); setHours(Number(e.target.value)); } },
          ...[1, 6, 24].map(n => h('option', { key: n, value: n }, n + ' 小时后恢复'))),
        view.autoAvailable && h('label', null, h('input', { type: 'checkbox', checked: adaptive, disabled: busy,
          onChange: (e: any) => { reset(); setAdaptive(e.target.checked); } }), '负反馈较多时允许阈值上调最多 0.05'),
        view.token ? h(React.Fragment, null,
          h('div', { role: 'status' },
            `${layer === 'session' ? '此会话' : '本群'}试用 ${hours} 小时。当前可用额度 ${view.remaining} 次。近 ${view.scored} 次有评分的决断中，${view.crossed} 次会跨过新阈值。${view.scoredAccepted == null ? "" : "其中放行 " + view.scoredAccepted + " 次，跳过 " + view.scoredSkipped + " 次。"}实际发送仍受其他规则限制。`),
          button('确认限时试用', 'apply', true))
          : button('预览影响', 'preview'))));
}

export function PsycheStatusCard(props: {
  readonly sessionId: string;
  readonly detail: ClientSessionDetail | null;
}) {
  const snap = props.detail?.companionSnapshot;
  const [outboxText, setOutboxText] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  if (!props.detail?.bridgeConnected || !snap) {
    return h(
      'div',
      { className: 'cim-card' },
      h('div', { className: 'cim-card-title' }, 'psyche-core 状态', h('span', { className: 'cim-tag warn' }, '待连接')),
      h(
        'div',
        { className: 'cim-muted-text' },
        '未检测到运行中的 dsh-companion-lab 桥接服务。启用 dsh-companion-lab 后将自动实时同步情绪、精力、关系锁与主动 Outbox。',
      ),
    );
  }

  const life = snap.lifeState ?? {};
  const rel = snap.relationshipLock ?? {};
  const pendingOutbox: any[] = Array.isArray(snap.pendingOutbox) ? snap.pendingOutbox : [];
  const lastCue = snap.lastTurnCue;
  const energyPct = Math.max(0, Math.min(100, Math.round(Number(life.energy ?? 0))));

  const handleSendOutbox = async () => {
    if (!outboxText.trim() || busy) return;
    setBusy(true);
    try {
      await imStore.enqueueOutbox({ sessionId: props.sessionId, text: outboxText.trim(), flushNow: true });
      setOutboxText('');
    } finally {
      setBusy(false);
    }
  };

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    props.detail.binding?.conversationType === 'group' &&
      h(GroupTrialPanel, { key: JSON.stringify([props.sessionId,props.detail.binding.bindingKey]), sessionId: props.sessionId,detail:props.detail }),
    h(
      'div',
      { className: 'cim-card' },
      h(
        'div',
        { className: 'cim-card-title' },
        h('span', null, `生命态 · ${snap.roleName ?? snap.roleId}`),
        h(
          'span',
          { className: life.sleepState === 'awake' ? 'cim-tag ok' : 'cim-tag purple' },
          life.sleepState === 'awake' ? '清醒' : life.sleepState === 'sleeping' ? '睡眠中' : '浅醒',
        ),
      ),
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', fontSize: 12 } },
        h('span', null, `心情：${life.moodDesc ?? '平静'}`),
        h('span', null, `精力 ${energyPct}%`),
      ),
      h('div', { className: 'cim-meter' }, h('div', { className: 'cim-meter-fill', style: { width: `${energyPct}%` } })),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11.5 } },
        h('span', { className: 'cim-muted-text' }, `喜 ${Number(life.joy ?? 0).toFixed(2)} / 怒 ${Number(life.anger ?? 0).toFixed(2)}`),
        h('span', { className: 'cim-muted-text' }, `哀 ${Number(life.sorrow ?? 0).toFixed(2)} / 惧 ${Number(life.fear ?? 0).toFixed(2)}`),
        h('span', { className: 'cim-muted-text' }, `关系：${rel.roleRelation ?? '未锁定'}`),
        h('span', { className: 'cim-muted-text' }, `称呼：${rel.preferredAddress ?? '默认'}`),
      ),
      lastCue
        ? h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' } },
            h('span', { className: 'cim-muted-text' }, `上轮记忆 Cue (#${lastCue.turnNo}):`),
            lastCue.cueHandles?.length
              ? lastCue.cueHandles.slice(0, 4).map((ch: string, i: number) =>
                  h('span', { key: i, className: 'cim-tag info' }, ch),
                )
              : h('span', { className: 'cim-tag' }, lastCue.l3Emitted ? '已注入 L3' : '无额外注入'),
          )
        : null,
    ),
    h(
      'div',
      { className: 'cim-card' },
      h(
        'div',
        { className: 'cim-card-title' },
        h('span', null, `主动搭话 Outbox (${pendingOutbox.length})`),
        h(
          'button',
          { type: 'button', className: 'cim-btn sm', onClick: () => void imStore.flushOutbox(props.sessionId) },
          '尝试发送到期消息',
        ),
      ),
      pendingOutbox.length > 0
        ? pendingOutbox.map((item) =>
            h(
              'div',
              {
                key: item.messageId,
                style: {
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  padding: '6px 8px',
                  borderRadius: 6,
                  background: 'rgba(168, 85, 247, 0.08)',
                },
              },
              h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' } }, item.text),
              h(
                'button',
                {
                  type: 'button',
                  className: 'cim-btn sm danger',
                  onClick: () => void imStore.withdrawOutbox(item.messageId, props.sessionId),
                },
                '撤回',
              ),
            ),
          )
        : h('div', { className: 'cim-muted-text' }, '暂无待投递的主动搭话消息。'),
      h(
        'div',
        { style: { display: 'flex', gap: 6 } },
        h('input', {
          className: 'cim-input',
          style: { flex: 1 },
          placeholder: '测试立即入队并投递一条主动搭话…',
          value: outboxText,
          onChange: (e: any) => setOutboxText(e.target.value),
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'cim-btn sm primary',
            disabled: busy || !outboxText.trim(),
            onClick: () => void handleSendOutbox(),
          },
          '触发',
        ),
      ),
    ),
  );
}

export function QrAndBotPanel(props: {
  readonly bots: readonly ClientBot[];
  readonly qrSession: ClientQrSession | null;
}) {
  const [name, setName] = React.useState('QQ 官方伴侣机器人');
  const [appId, setAppId] = React.useState('');
  const [appSecret, setAppSecret] = React.useState('');
  const [ownerOpenid, setOwnerOpenid] = React.useState('');
  const [groupPolicy, setGroupPolicy] = React.useState<'allow_interject' | 'mention_only'>('allow_interject');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);

  const handleSaveManual = async () => {
    if (!appId.trim() || !appSecret.trim()) {
      setMsg('请填写 QQ 官方机器人 AppID 和 AppSecret');
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await imStore.saveBot({
        name,
        platform: 'qq_official',
        appId: appId.trim(),
        appSecret: appSecret.trim(),
        ownerOpenid: ownerOpenid.trim(),
        groupPolicy,
        enabled: true,
      });
      if (res.ok) {
        setAppId('');
        setAppSecret('');
        setMsg('机器人凭证已保存到服务器的 state.json。请限制文件访问权限，然后点击「启动连接」。');
      } else {
        setMsg(res.error ?? '保存失败');
      }
    } finally {
      setBusy(false);
    }
  };

  const qr = props.qrSession;

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
    h(
      'div',
      { className: 'cim-card' },
      h(
        'div',
        { className: 'cim-card-title' },
        h('span', null, '方式一：手机 QQ 扫码一键创建并接入腾讯官方机器人（推荐）'),
        h('span', { className: 'cim-tag ok' }, '免公网 IP · WebSocket'),
      ),
      h(
        'div',
        { className: 'cim-muted-text' },
        '使用官方 @tencent-connect/qqbot-connector 协议：手机 QQ 扫码确认后自动获取 AppID 与 AppSecret，直接启动官方 WebSocket 长连接，无需域名、无需 HTTPS 证书。',
      ),
      h(
        'div',
        { className: 'cim-qr-box' },
        qr && qr.qrDataUrl && (qr.status === 'waiting_scan' || qr.status === 'scanned')
          ? h('img', { src: qr.qrDataUrl, alt: '手机 QQ 扫码接入机器人' })
          : null,
        h(
          'div',
          { style: { fontSize: 12.5, fontWeight: 500 } },
          !qr
            ? '点击下方按钮生成专属绑定二维码'
            : qr.status === 'starting'
              ? '正在向腾讯开放平台申请二维码…'
              : qr.status === 'waiting_scan'
                ? '请用手机 QQ 扫描上方二维码完成创建/授权'
                : qr.status === 'scanned'
                  ? '已扫码，请在手机 QQ 上点击确认…'
                  : qr.status === 'success'
                    ? `接入成功！AppID: ${qr.appId ?? ''}，已自动启动连接`
                    : qr.status === 'cancelled'
                      ? '已取消扫码'
                      : `扫码失败：${qr.error ?? '请重试'}`,
        ),
        h(
          'div',
          { style: { display: 'flex', gap: 8 } },
          h(
            'button',
            {
              type: 'button',
              className: 'cim-btn primary',
              onClick: () => void imStore.startQrLogin(),
            },
            qr && qr.status === 'waiting_scan' ? '刷新二维码' : '生成手机 QQ 扫码二维码',
          ),
          qr && (qr.status === 'starting' || qr.status === 'waiting_scan' || qr.status === 'scanned')
            ? h(
                'button',
                { type: 'button', className: 'cim-btn', onClick: () => void imStore.cancelQrLogin() },
                '取消',
              )
            : null,
        ),
      ),
    ),
    h(
      'div',
      { className: 'cim-card' },
      h('div', { className: 'cim-card-title' }, '方式二：手动填写 QQ 开放平台 AppID / AppSecret'),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 } },
        h('input', { className: 'cim-input', placeholder: '机器人名称', value: name, onChange: (e: any) => setName(e.target.value) }),
        h('input', { className: 'cim-input', placeholder: 'AppID (如 102xxxxxx)', value: appId, onChange: (e: any) => setAppId(e.target.value) }),
        h('input', { className: 'cim-input', type: 'password', placeholder: 'AppSecret（在 DSH 服务器上明文保存）', value: appSecret, onChange: (e: any) => setAppSecret(e.target.value) }),
        h('input', { className: 'cim-input', placeholder: '主人 OpenID（仅填写可信用户）', value: ownerOpenid, onChange: (e: any) => setOwnerOpenid(e.target.value) }),
        ownerOpenid.trim() === '*' ? h('div', { className: 'cim-tag warn' }, '警告：* 会向所有私聊用户开放终端和文件工具。') : null,
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
        h(
          'select',
          { className: 'cim-select', value: groupPolicy, onChange: (e: any) => setGroupPolicy(e.target.value) },
          h('option', { value: 'allow_interject' }, '群聊策略：允许非 @ 静默旁听 + psyche-core 意愿插话'),
          h('option', { value: 'mention_only' }, '群聊策略：仅响应 @机器人 消息'),
        ),
        h(
          'button',
          { type: 'button', className: 'cim-btn primary', disabled: busy, onClick: () => void handleSaveManual() },
          '保存机器人配置',
        ),
      ),
      msg ? h('div', { className: 'cim-muted-text', style: { color: '#38bdf8' } }, msg) : null,
    ),
    h(
      'div',
      { className: 'cim-card' },
      h('div', { className: 'cim-card-title' }, `已配置机器人 (${props.bots.length})`),
      props.bots.length === 0
        ? h('div', { className: 'cim-muted-text' }, '暂无机器人，请先扫码或手动添加。')
        : props.bots.map((bot) =>
            h(
              'div',
              {
                key: bot.botId,
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--dsw-alias-border-subtle, rgba(130,145,175,0.2))',
                  flexWrap: 'wrap',
                },
              },
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 13 } },
                  h('span', { className: `cim-dot ${bot.connectionState === 'connected' ? 'online' : bot.connectionState}` }),
                  bot.name,
                  h('span', { className: 'cim-tag info' }, `AppID: ${bot.appId || '未填'}`),
                  bot.dryRun ? h('span', { className: 'cim-tag warn' }, '试运行') : null,
                  bot.nonMentionGroupObserved ? h('span', { className: 'cim-tag ok' }, '已支持群非 @ 监听') : null,
                ),
                h(
                  'div',
                  { className: 'cim-muted-text' },
                  `状态：${bot.connectionState} · 密钥：${bot.appSecretSet ? '已保存在服务器' : '缺失'} · 主动搭话：${bot.allowProactive ? '开' : '关'}${bot.lastError ? ` · 错误：${bot.lastError}` : ''}`,
                ),
              ),
              h(
                'div',
                { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                bot.connectionState === 'connected'
                  ? h('button', { type: 'button', className: 'cim-btn sm', onClick: () => void imStore.stopBot(bot.botId) }, '断开')
                  : h('button', { type: 'button', className: 'cim-btn sm primary', onClick: () => void imStore.startBot(bot.botId) }, '启动连接'),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'cim-btn sm',
                    onClick: () => void imStore.saveBot({ botId: bot.botId, dryRun: !bot.dryRun }),
                  },
                  bot.dryRun ? '退出试运行' : '切换试运行',
                ),
                h(
                  'button',
                  { type: 'button', className: 'cim-btn sm danger', onClick: () => void imStore.deleteBot(bot.botId) },
                  '删除',
                ),
              ),
            ),
          ),
    ),
  );
}

export function AliasesAndStickersPanel(props: {
  readonly aliases: readonly ClientAlias[];
  readonly stickers: readonly ClientSticker[];
}) {
  const [extId, setExtId] = React.useState('');
  const [nickname, setNickname] = React.useState('');
  const [isOwner, setIsOwner] = React.useState(false);


  const handleAddAlias = async () => {
    if (!extId.trim() || !nickname.trim()) return;
    await imStore.saveAlias({
      platform: 'qq_official',
      externalId: extId.trim(),
      nickname: nickname.trim(),
      isOwner,
    });
    setExtId('');
    setNickname('');
    setIsOwner(false);
  };



  return h(
    'div',
    { className: 'cim-assets-layout' },
    h(StickerGallery, { items: props.stickers }),
    h(
      'div',
      { className: 'cim-card' },
      h('div', { className: 'cim-card-title' }, 'OpenID 昵称与主人映射库'),
      h(
        'div',
        { className: 'cim-muted-text' },
        '腾讯官方 QQ 机器人使用加密 OpenID 标识用户。在此为常见 OpenID 绑定真实昵称或标记为主人（主人私聊自动路由至完整工具 Preset，其余全部安全隔离）。',
      ),
      h('input', { className: 'cim-input', placeholder: 'QQ OpenID', value: extId, onChange: (e: any) => setExtId(e.target.value) }),
      h('input', { className: 'cim-input', placeholder: '称呼 / 昵称', value: nickname, onChange: (e: any) => setNickname(e.target.value) }),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
        h(
          'label',
          { style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 } },
          h('input', { type: 'checkbox', checked: isOwner, onChange: (e: any) => setIsOwner(Boolean(e.target.checked)) }),
          '标记为主人 (Owner)',
        ),
        h('button', { type: 'button', className: 'cim-btn sm primary', onClick: () => void handleAddAlias() }, '添加映射'),
      ),
      props.aliases.map((a) =>
        h(
          'div',
          {
            key: a.key,
            style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, paddingTop: 6, borderTop: '1px solid rgba(130,145,175,0.14)' },
          },
          h('span', null, `${a.nickname} (${a.externalId.slice(0, 12)}…) `, a.isOwner ? h('span', { className: 'cim-tag ok' }, '主人') : null),
          h('button', { type: 'button', className: 'cim-btn sm danger', onClick: () => void imStore.deleteAlias(a.key) }, '删除'),
        ),
      ),
    ),
  );
}
