import * as React from 'react';
import { languages, providers, supportsEmotion, type Language, type ModelCatalog, type ModelRoute, type PublicMediaConfig } from '../multimodal.ts';
import { apiJson, imStore, type ClientBinding, type ClientSticker } from './store.ts';

const h = React.createElement;
const label = (name: string, control: React.ReactNode) => h('label', { className: 'cim-mm-field' }, name, control);
const hint = (message: string) => h('div', { className: 'cim-mm-help' }, message);
const notice = (message: string) => message && h('div', { className: 'cim-mm-notice', role: 'status' }, message);
function toggle(name: string, checked: boolean, change: (next: boolean) => void, key = name) {
  return h('label', { key, className: 'cim-mm-toggle' }, h('input', { type: 'checkbox', checked,
    onChange: (ev: React.ChangeEvent<HTMLInputElement>) => change(ev.target.checked) }), name);
}
function field(name: string, value: string, change: (s: string) => void, placeholder = '', secret = false) {
  return label(name, h('input', { className: 'cim-input', type: secret ? 'password' : 'text',
    autoComplete: secret ? 'new-password' : 'off', value, placeholder, spellCheck: false,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => change(e.target.value) }));
}
function select(name: string, value: string, options: Record<string, string>, change: (s: string) => void) {
  return label(name, h('select', { className: 'cim-select', value,
    onChange: (ev: React.ChangeEvent<HTMLSelectElement>) => change(ev.target.value) },
  Object.entries(options).map(([key, desc]) => h('option', { key, value: key }, desc))));
}
function button(name: string, click: () => void, variant = '', disabled = false) {
  return h('button', { type: 'button', disabled, onClick: click, className: 'cim-btn ' + variant }, name);
}

type Draft = PublicMediaConfig & { chatKey?: string; speechKey?: string };
interface MediaReply {
  ok: boolean;
  config: PublicMediaConfig;
  catalog?: ModelCatalog;
  stats: { added: number; checked: number; failed: number; skipped: number;
    daily?: { day: string; used: number; ready: number; pending: number; notSticker: number; notShareable: number;
      lowConfidence: number; untagged: number; failed: number; cancelled: number; unknown: number } };
  error?: string;
}

export function MultimodalPanel({ bindings, dryRun }: { bindings: readonly ClientBinding[]; dryRun: boolean }) {
  const [draft, setDraft] = React.useState<Draft>();
  const [catalog, setCatalog] = React.useState<ModelCatalog>();
  const [stats, setStats] = React.useState<MediaReply['stats']>();
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [page, setPage] = React.useState<'vision' | 'speech'>('vision');
  const groups = bindings.filter(b => b.conversationType === 'group' && b.platform === 'qq_official');
  const sync = async (save: boolean) => {
    setBusy(true);
    try {
      const payload = draft && { ...draft, collectGroups: draft.collectGroups.filter(id => groups.some(g => g.bindingKey === id)) };
      const result = await apiJson<MediaReply>('/multimodal', save ? { method: 'PATCH', body: JSON.stringify(payload) } : {});
      if (!result.ok) return setMessage(result.error || '操作失败');
      setDraft(result.config);
      setStats(result.stats);
      setCatalog(result.catalog);
      setDirty(false);
      setMessage(save ? '设置已保存，从下一次消息生效。' : '');
    } catch { setMessage('暂时无法连接 IM 服务。'); }
    finally { setBusy(false); }
  };
  React.useEffect(() => { void sync(false); }, []);
  if (!draft) return h('div', { className: 'cim-card' }, message || '正在读取多模态设置…',
    message && button('重试', () => void sync(false), '', busy));
  const d = draft;
  const patch = (change: Partial<Draft>) => {
    setDraft(old => old && ({ ...old, ...change }));
    setDirty(true);
    setMessage('');
  };
  const option = (title: string, key: keyof Draft, values: Record<string, string>) =>
    select(title, String(d[key]), values, v => patch({ [key]: v }));
  const slider = (title: string, key: 'confidence' | 'dailyLimit' | 'probability', min = 0, max = 100) =>
    label(title + ' · ' + d[key] + (key === 'dailyLimit' ? ' 张' : '%'), h('input', { type: 'range', min, max, value: d[key],
      onChange: (ev: React.ChangeEvent<HTMLInputElement>) => patch({ [key]: Number(ev.target.value) }) }));
  const secret = (key: 'chatKey' | 'speechKey', saved: boolean) => h('div', { className: 'cim-mm-secret' },
    field('接口密钥', d[key] ?? '', v => patch({ [key]: v || undefined }),
      d[key] === '' ? '保存后清除' : saved ? '已保存，留空保留' : '本地服务可留空', true),
    saved && button(d[key] === '' ? '撤销清除' : '清除', () => patch({ [key]: d[key] === '' ? undefined : '' }), 'sm'));
  const pair = (...children: React.ReactNode[]) => h('div', { className: 'cim-mm-pair' }, ...children);
  const card = (title: string, ...children: React.ReactNode[]) => h('section', { className: 'cim-card cim-mm-card' },
    h('h3', null, title), ...children);
  const channel = d.speechProvider;
  const selected = d.languageMode === 'translate' ? [d.targetLanguage] : d.readLanguages;
  const routeKey = (route?: ModelRoute | null) => route ? JSON.stringify([route.provider, route.model]) : 'custom';
  const choose = (key: 'visionRoute' | 'translationRoute') => {
    const vision = key === 'visionRoute';
    const value = routeKey(d[key]);
    const options: Record<string, string> = { custom: '自定义接口 · Chat Completions' };
    const models = catalog?.models.filter(m => vision ? catalog.attachments && m.image : m.text) ?? [];
    for (const m of models) {
      const provider = m.providerName === m.provider ? m.provider : m.providerName + ' (' + m.provider + ')';
      const model = m.name === m.model ? m.model : m.name + ' (' + m.model + ')';
      options[routeKey(m)] = 'DSH · ' + provider + ' / ' + model + (!m.declared ? ' · 输入能力未声明' : '');
    }
    const missing = !(value in options);
    if (missing) options[value] = '不可用 · ' + d[key]?.provider + ' / ' + d[key]?.model;
    return h(React.Fragment, null,
      select(vision ? '识图来源' : '翻译来源', value, options, id => {
        const m = models.find(row => routeKey(row) === id);
        if (m || id === 'custom') patch({ [key]: m ? { provider: m.provider, model: m.model } : null });
      }),
      missing && hint('请重新选择模型。不可用时会暂停此项调用。'));
  };
  const custom = !d.visionRoute || !d.translationRoute;
  const chat = card('识图与翻译接口',
    choose('visionRoute'), choose('translationRoute'),
    hint(!catalog?.ready ? 'DSH 模型服务暂不可用。可使用自定义接口。' :
      !catalog.attachments ? 'DSH 附件服务不可用，暂时无法使用 DSH 识图。' :
      !catalog.models.some(m => m.image) ? '暂无可用的 DSH 识图模型。请先在 DSH 设置中为模型声明图片输入。' :
      '识图只列出 DSH 声明支持图片输入的模型。修改 DSH 模型后可点「重新读取」。'),
    !!catalog?.unavailable && hint(catalog.unavailable + ' 个供应商未能返回模型列表。'),
    custom && h(React.Fragment, null,
      field('模型接口', d.chatUrl, v => patch({ chatUrl: v }), 'https://…/v1/chat/completions'),
      !d.visionRoute && field('识图模型', d.visionModel, v => patch({ visionModel: v }), '多模态模型 ID'),
      !d.translationRoute && field('翻译模型', d.translationModel, v => patch({ translationModel: v }),
        d.visionRoute ? '文本模型 ID' : '默认复用自定义识图模型'),
      secret('chatKey', d.hasChatKey),
      hint('自定义模型共用此地址和密钥。更换地址时需重填密钥。远程使用 HTTPS，本机支持回环地址。')));
  const day = stats?.daily;
  const library = card('上传与群聊收图',
    toggle('上传后自动识别标签', d.tagUploads, v => patch({ tagUploads: v })),
    hint('人工填写的标签优先。可在「表情包与别名库」修改标签、审核候选或移除表情。'),
    pair(slider('自动通过置信度', 'confidence', 80), slider('每日群图识别总量', 'dailyLimit', 1, 200)),
    h('strong', null, '允许收图的群 · ' + d.collectGroups.length),
    hint('选中群的新图片会发送给识图模型。通过的表情可用于其他群聊，私聊不可用。停用收图后，已入库表情仍保留。'),
    groups.length ? h('div', { className: 'cim-mm-groups' }, groups.map(g =>
      toggle(g.title + ' · ' + g.botId, d.collectGroups.includes(g.bindingKey), enabled => patch({
        collectGroups: enabled ? [...d.collectGroups, g.bindingKey] : d.collectGroups.filter(id => id !== g.bindingKey),
      }), g.bindingKey))) : hint('尚未绑定 QQ 群。建立群聊会话后，群名会显示在这里。'),
    day ? h('div', null,
      h('strong', null, day.day + ' · UTC 识图已用 ' + day.used + ' 次'),
      hint('自动入库 ' + day.ready + ' · 转入待审 ' + day.pending + ' · 非表情 ' + day.notSticker +
        ' · 不宜共享 ' + day.notShareable + ' · 低置信 ' + day.lowConfidence + ' · 缺标签 ' + day.untagged),
      hint('调用失败 ' + day.failed + ' · 取消 ' + day.cancelled + ' · 处理中或旧版未记录 ' + day.unknown +
        '。北京时间每天 08:00 重置，人工审核不改变首次识别统计。'))
      : stats && hint('本次运行截至读取时已识别 ' + stats.checked + ' 张，入库或待审 ' + stats.added +
      ' 张，未收录 ' + stats.skipped + ' 张，失败 ' + stats.failed + ' 张。'));
  const provider = card('语音合成服务',
    toggle('自动合成语音', d.speechEnabled, v => patch({ speechEnabled: v })),
    select('接口协议', channel, providers, v => patch({ speechProvider: v as Draft['speechProvider'], speechUrl: '',
      speechKey: '', speechModel: '', voice: '', voices: {}, emotions: false })),
    field('合成接口', d.speechUrl, v => patch({ speechUrl: v }),
      { openai: 'https://…/v1/audio/speech', azure: 'https://…/cognitiveservices/v1',
        http: 'https://…/speak', gptSovits: 'http://127.0.0.1:9880/tts' }[channel]),
    secret('speechKey', d.hasSpeechKey),
    channel === 'gptSovits' ? h(React.Fragment, null,
      field('参考音频路径', d.reference, v => patch({ reference: v }), '合成服务所在主机上的路径'),
      option('参考音频语言', 'referenceLanguage', languages),
      field('参考音频文本', d.referenceText, v => patch({ referenceText: v }))) :
      h(React.Fragment, null,
        channel !== 'azure' && field('语音模型', d.speechModel, v => patch({ speechModel: v })),
        field('默认音色', d.voice, v => patch({ voice: v }), channel === 'azure' ? 'zh-CN-XiaoxiaoNeural' : '音色 ID'),
        h('details', null, h('summary', null, '按语言设置音色'),
          selected.map(lang => h('div', { key: lang }, field(languages[lang], d.voices[lang] || '',
            voice => patch({ voices: { ...d.voices, [lang]: voice } }), '沿用默认音色'))))),
    supportsEmotion(channel, d.speechModel) ? h(React.Fragment, null,
      toggle('当前服务和音色支持情绪', d.emotions, v => patch({ emotions: v })),
      hint(channel === 'openai' ? '仅在模型支持 instructions 时开启。默认不添加语气指令。' :
        '开启后将 PsycheCore 的情绪映射为合成风格。没有匹配时省略。')) : hint('当前协议不发送情绪标签。'),
    channel === 'http' && hint('POST JSON 字段为 text、language、voice、model、format 和可选的 emotion。返回 WAV 或 SILK 二进制。'));
  const playback = card('触发与投递',
    option('允许朗读的会话', 'scope', { direct: '仅私聊', group: '仅群聊', both: '群聊和私聊' }),
    slider('每次回复触发概率', 'probability'),
    option('发送形式', 'delivery', { both: '文字和语音', voice: '仅语音，失败时发原文' }),
    option('朗读方式', 'languageMode', { original: '按回复原文语言朗读', translate: '固定语言，必要时翻译' }),
    d.languageMode === 'translate' ? h(React.Fragment, null, option('目标语种', 'targetLanguage', languages),
      choose('translationRoute'),
      hint('只翻译待朗读的内容，文字保留原文。' + (d.translationRoute ? '' : '自定义接口在「识图与收图」中配置。'))) :
      h(React.Fragment, null, h('strong', null, '触发语种'),
        h('div', { className: 'cim-mm-langs' }, (Object.keys(languages) as Language[]).map(lang =>
          toggle(languages[lang], d.readLanguages.includes(lang), enabled => patch({
            readLanguages: enabled ? [...d.readLanguages, lang] : d.readLanguages.filter(v => v !== lang),
          })))),
        hint('根据文字字符判断语种。纯汉字按中文处理，纯拉丁字母按英语处理。')),
    hint('命中后仅把待朗读的回复发给合成服务。每轮最多一条语音，长文、网址、代码和纯表情跳过。'));
  return h('div', { className: 'cim-mm' },
    h('div', { className: 'cim-mm-toolbar' },
      h('div', { className: 'cim-mm-actions' },
        button('识图与收图', () => setPage('vision'), page === 'vision' ? 'primary' : ''),
        button('语音与翻译', () => setPage('speech'), page === 'speech' ? 'primary' : '')),
      h('div', { className: 'cim-mm-actions' }, dirty && hint('未保存'),
        button('重新读取', () => void sync(false), '', busy),
        button(busy ? '处理中…' : '保存设置', () => void sync(true), 'primary', busy || !dirty))),
    notice(message), dryRun && hint('全局试运行中，收图、识图和合成均暂停。'),
    h('fieldset', { disabled: busy, className: 'cim-mm-columns' },
      page === 'vision' ? chat : provider, page === 'vision' ? library : playback));
}

function toDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

export function StickerGallery({ items }: { items: readonly ClientSticker[] }) {
  const [filter, setFilter] = React.useState('all');
  const [query, setQuery] = React.useState('');
  const [manual, setManual] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [id, setId] = React.useState('');
  const [tags, setTags] = React.useState('');
  const file = React.useRef<HTMLInputElement | null>(null);
  const selected = items.find(item => item.stickerId === id);
  const pending = items.filter(item => item.status === 'pending').length;
  const active = items.filter(s => (filter === 'all' || (filter === 'pending' ? s.status === 'pending' :
    filter === 'group' ? s.source === 'group' : s.source !== 'group')) &&
    [s.tag, ...(s.tags ?? [])].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try { await fn(); } catch { setMessage('操作失败，请检查 IM 服务和图片。'); }
    finally { setBusy(false); }
  };
  const upload = async (files: File[]) => {
    let added = 0, repeated = 0, failed = 0;
    let warning = '';
    for (const image of files) {
      if (image.size > 8 * 1024 * 1024) { failed++; warning = '图片不能超过 8 MiB。'; continue; }
      const res = await imStore.uploadSticker({ tag: manual, dataBase64: await toDataUrl(image), fileName: image.name });
      if (!res.ok) failed++;
      else if (res.duplicate) repeated++;
      else added++;
      warning = res.error || res.warning || warning;
    }
    setMessage('新增 ' + added + ' 张，重复 ' + repeated + ' 张，失败 ' + failed + ' 张。' + warning);
    if (!failed) setManual('');
  };
  const update = (action: 'save' | 'approve' | 'suggest' | 'delete') => run(async () => {
    const url = '/stickers/' + encodeURIComponent(id);
    const res = action === 'suggest' ? await apiJson(url + '/suggest', { method: 'POST' }) :
      action === 'delete' ? await apiJson(url, { method: 'DELETE' }) :
        await apiJson(url, { method: 'PATCH', body: JSON.stringify({ tags, approve: action === 'approve' }) });
    if (!res.ok) return setMessage(res.error || '操作失败');
    if (action === 'suggest') {
      setTags(res.tags.join('，'));
      setMessage('模型建议已填入编辑框，保存后生效。');
      return;
    }
    await imStore.refreshBootstrap();
    setId('');
    setMessage(action === 'delete' ? '已移除表情。' : action === 'approve' ? '已通过审核。' : '标签已保存。');
  });
  return h('div', { className: 'cim-card cim-mm-card' },
    h('h3', null, '表情包库 · ' + items.length),
    hint('在「多模态」开启识图后可直接上传。首个标签用于展示，其他标签也能匹配。群聊收集的表情仅供群聊共享。'),
    h('div', { className: 'cim-mm-actions' },
      h('input', { className: 'cim-input', 'aria-label': '上传时指定标签', placeholder: '可选标签，用逗号分隔',
        value: manual, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setManual(e.target.value) }),
      h('input', { ref: file, hidden: true, type: 'file', accept: 'image/jpeg,image/png,image/gif,image/webp', multiple: true,
        onChange: (ev: React.ChangeEvent<HTMLInputElement>) => {
          const files = Array.from(ev.target.files ?? []);
          ev.target.value = '';
          if (files.length) void run(() => upload(files));
        } }),
      button(busy ? '处理中…' : '上传表情', () => file.current?.click(), 'primary', busy)),
    h('div', { className: 'cim-mm-actions' },
      h('input', { className: 'cim-input', type: 'search', 'aria-label': '搜索标签', placeholder: '搜索标签', value: query,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value) }),
      h('select', { className: 'cim-select', 'aria-label': '筛选表情', value: filter,
        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setFilter(e.target.value) },
        h('option', { value: 'all' }, '全部表情'), h('option', { value: 'pending' }, '待审核 · ' + pending),
        h('option', { value: 'group' }, '群聊收集'), h('option', { value: 'upload' }, '手动上传'))),
    notice(message),
    selected && h('section', { className: 'cim-mm-editor' },
      h('img', { src: selected.assetUrl, alt: selected.tag }),
      h('div', null, hint((selected.source === 'group' ? '群聊共享' : '手动上传') +
        (selected.confidence != null ? ' · 识图置信度 ' + Math.round(selected.confidence * 100) + '%' : '') +
        (selected.edited ? ' · 已编辑' : '') + (selected.status === 'pending' ? ' · 待审核' : ' · 可用')),
        field('标签', tags, setTags, '例如 开心，击掌，庆祝'),
        h('div', { className: 'cim-mm-actions' },
          selected.status === 'pending' && button('通过并入库', () => void update('approve'), 'sm primary', busy || !tags.trim()),
          button('保存标签', () => void update('save'), 'sm', busy || !tags.trim()),
          button('重新识别', () => void update('suggest'), 'sm', busy),
          button('删除', () => { if (window.confirm('移除这张表情并阻止自动重复收集？')) void update('delete'); }, 'sm danger', busy),
          button('关闭', () => setId(''), 'sm', busy)))),
    !active.length && hint('这里还没有匹配的表情。'),
    h('div', { className: 'cim-mm-grid' }, active.map(s => h('button', {
      type: 'button', className: 'cim-mm-tile', key: s.stickerId, disabled: busy, 'aria-pressed': id === s.stickerId,
      onClick: () => { setId(s.stickerId); setTags((s.tags ?? [s.tag]).join('，')); setMessage(''); },
    }, h('img', { src: s.assetUrl, alt: s.tag, loading: 'lazy' }), h('span', null, s.tag),
    h('small', null, s.status === 'pending' ? '待审核' : s.source === 'group' ? '群聊共享' : '手动上传')))));
}
