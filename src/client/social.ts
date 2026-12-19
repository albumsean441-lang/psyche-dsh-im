import * as React from 'react';
import type { SocialTools } from '../hub/social-tools.ts';
import { apiJson } from './store.ts';

type Groups = ReturnType<SocialTools['list']>;
const h = React.createElement;
const note = (s: string) => h('div', { className: 'cim-mm-help' }, s);

export function SocialPanel() {
  const [groups, setGroups] = React.useState<Groups>([]);
  const [active, setActive] = React.useState('');
  const [alias, setAlias] = React.useState('');
  const [selected, setSelected] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const group = groups.find(g => g.key === active) ?? groups[0];
  const load = async (action?: string, details: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      const result = await apiJson<{ ok: boolean; groups: Groups; error?: string }>('/social', action
        ? { method: 'PATCH', body: JSON.stringify({ key: group?.key, action, ...details }) } : {});
      if (!result.ok) return setMessage(result.error || '操作失败');
      setGroups(result.groups);
      setSelected('');
      setMessage(action ? '已保存' : '');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '读取失败');
    } finally { setBusy(false); }
  };
  React.useEffect(() => { void load(); }, []);
  const button = (label: string, fn: () => void, primary = false, block = false) =>
    h('button', { type: 'button', className: 'cim-btn sm' + (primary ? ' primary' : ''), disabled: busy || block,
      onClick: fn }, label);
  return h('section', { className: 'cim-card cim-mm-card' },
    h('div', { className: 'cim-mm-toolbar' }, h('h3', null, '从本群示范中学习'), button('刷新证据', () => void load())),
    note('选择一个群，观察群友如何 @ 其他机器人。默认在本地提取指令模板和配对信息。关闭后清除此群的学习记录及授权。'),
    message && h('div', { className: 'cim-mm-notice', role: 'status' }, message),
    !group ? note(busy ? '正在加载群列表…' : '尚未绑定 QQ 群。请先接入机器人并建立群会话。') :
      h('div', { className: 'cim-mm-actions' },
        h('select', { className: 'cim-select', 'aria-label': '观察群', disabled: busy, value: group.key,
          onChange: (ev: React.ChangeEvent<HTMLSelectElement>) => {
            setActive(ev.target.value); setSelected(''); setMessage('');
          } }, groups.map(g => h('option', { key: g.key, value: g.key }, (g.enabled ? '观察中 · ' : '关闭 · ') + g.title + ' · ' + g.key))),
        group.enabled ? button('关闭并清除', () => {
          if (window.confirm('清除此群的学习记录和全部调用授权？')) void load('disable');
        }) : button('开启本群观察', () => void load('enable'), true)),
    group?.enabled && h(React.Fragment, null,
      h('div', { className: 'cim-mm-notice' },
        '仅在群友明确 @ 本机器人并发送“调用 别名 参数”时尝试一次。需在 DSH 陪伴工具权限中允许群聊使用 psyche_call_group_bot，并启用 QQ Markdown。'),
      h('label', { className: 'cim-mm-toggle' }, h('input', { type: 'checkbox',
        checked: !!group.analyzeImages, disabled: busy || (!group.vision && !group.analyzeImages),
        onChange: (ev: React.ChangeEvent<HTMLInputElement>) => void load('images', { enabled: ev.target.checked }) }),
        '分析本群机器人的图片回执'),
      note('开启后，仅将已配对且文字不足的机器人回图发给所选识图服务。每条最多一张，每群每天最多 20 张。图片不进表情库，识图结果不能授予调用权。'),
      !group.vision && note('请先在「多模态」中选择识图模型。'),
      !group.markdown && note('当前机器人未启用 Markdown，只能观察。'),
      group.lastStatus && note('最近一次处理 · ' + group.lastStatus),
      !group.candidates.length && note('等待可验证的示范。需要腾讯推送他人提及、明确的发送者身份及机器人的关联回复。'),
      h('div', { className: 'cim-mm-columns' }, group.candidates.map(c => {
        const act = (action: string) => void load(action, { id: c.id });
        return h('section', { key: c.id, className: 'cim-card cim-mm-card' },
          h('div', { className: 'cim-mm-toolbar' }, h('h3', null, c.effect ?? (c.images ? '图片回执' : '未识别')),
            h('span', null, c.alias ? '已批准' : c.rejected ? '已忽略' : c.reason ? '观察中' : '待审核')),
          h('code', null, c.syntax), note('目标成员 · ' + c.target),
          note(c.total + ' 次配对 · ' + c.speakers + ' 位有效示范者 · ' + c.matches + ' 次匹配 · ' + c.quotes + ' 次匹配有引用'),
          note(c.errors + ' 次不符 · 置信度 ' + c.confidence + '%' + (c.median == null ? '' : ' · 回复中位数 ' + c.median + ' 秒')),
          !!c.images && note('图片回执 ' + c.images + ' 次 · 识图分类 ' + c.classified + ' 次 · 待核实 ' + c.pending + ' 次'),
          !!c.unverified && note(c.unverified + ' 次身份信息不完整，仅作观察。'),
          c.alias ? h('div', { className: 'cim-mm-actions' },
            h('code', null, '@本机器人 调用 ' + c.alias + (c.suffix ? ' ' + c.suffix : '')),
            button('撤销', () => act('revoke'))) :
          c.rejected ? button('恢复观察', () => act('restore')) :
          selected === c.id ? h(React.Fragment, null,
            note('请核对目标身份与实际语义。批准后，本群成员可请求向目标发送该只读查询。'),
            h('input', { className: 'cim-input', 'aria-label': '调用别名', value: alias,
              placeholder: '2 至 12 个汉字或字母', maxLength: 12,
              onChange: (ev: React.ChangeEvent<HTMLInputElement>) => setAlias(ev.target.value) }),
            h('div', { className: 'cim-mm-actions' },
              button('已核实只读，批准', () => void load('approve', { id: c.id, effect: c.effect,
                updated: c.updated, readOnly: true, alias }), true, !alias.trim()),
              button('取消', () => setSelected('')))) :
          h('div', { className: 'cim-mm-actions' },
            c.reason ? note(c.reason) : button('审核指令', () => { setSelected(c.id); setAlias(c.effect ?? ''); }, true),
            button('忽略', () => act('reject'))));
      }))));
}
