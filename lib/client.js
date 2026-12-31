window.__ModuleLoader__.load({
  id: "dsh-companion-im",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.ts
var index_exports = {};
__export(index_exports, {
  CompanionImWorkbenchPage: () => CompanionImWorkbenchPage,
  SessionImRightPane: () => SessionImRightPane,
  SessionRowQqBadge: () => SessionRowQqBadge,
  TurnTailDeliveryReceipt: () => TurnTailDeliveryReceipt,
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var React7 = __toESM(require("react"), 1);

// src/client/components.ts
var React3 = __toESM(require("react"), 1);

// src/multimodal.ts
var languages = { zh: "\u4E2D\u6587", ja: "\u65E5\u8BED", en: "\u82F1\u8BED", ko: "\u97E9\u8BED", ru: "\u4FC4\u8BED" };
var providers = {
  openai: "OpenAI \u517C\u5BB9 \xB7 Audio Speech",
  gptSovits: "GPT-SoVITS \xB7 API v2",
  azure: "Azure Speech \xB7 SSML",
  http: "\u81EA\u5B9A\u4E49 HTTP \xB7 JSON"
};
function supportsEmotion(provider, model) {
  return provider === "azure" || provider === "http" || provider === "openai" && !!model && !/^tts-1(?:-|$)/i.test(model);
}
function canSendSticker(item, room) {
  return (!item.status || item.status === "ready") && (item.source !== "group" || room === "group");
}

// src/client/media.ts
var React = __toESM(require("react"), 1);

// src/client/store.ts
var API_BASE = "/api/companion-im";
async function apiJson(path, init) {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...init?.headers ?? {}
    },
    ...init
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok && data && typeof data === "object" && !("ok" in data)) {
    throw new Error(`HTTP ${res.status}`);
  }
  return data;
}
function initialState() {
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
      ttsEndpointUrl: "",
      ttsVoice: "zh-CN-XiaoxiaoNeural"
    },
    bots: [],
    bindings: [],
    aliases: [],
    stickers: [],
    qrSession: null,
    presets: { owner: "companion-owner-private", social: "companion-social" },
    sessionsById: {},
    psycheOverview: null
  };
}
var CompanionImClientStore = class {
  state = initialState();
  listeners = /* @__PURE__ */ new Set();
  eventSource = null;
  reconnectTimer = null;
  started = false;
  loadingSessions = /* @__PURE__ */ new Set();
  getSnapshot = () => this.state;
  subscribe = (listener) => {
    this.listeners.add(listener);
    if (!this.started && typeof window !== "undefined") {
      this.start();
    }
    return () => {
      this.listeners.delete(listener);
    };
  };
  setState(updater) {
    this.state = updater(this.state);
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
      }
    }
  }
  start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    void this.refreshBootstrap();
    this.connectSse();
  }
  stop() {
    this.started = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
      }
      this.eventSource = null;
    }
  }
  connectSse() {
    if (!this.started || typeof EventSource === "undefined") return;
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
      }
    }
    const es = new EventSource(`${API_BASE}/events`);
    this.eventSource = es;
    es.addEventListener("connected", () => {
      this.setState((s) => ({ ...s, sseConnected: true }));
    });
    es.onerror = () => {
      this.setState((s) => ({ ...s, sseConnected: false }));
      try {
        es.close();
      } catch {
      }
      this.eventSource = null;
      if (this.started && !this.reconnectTimer) {
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.connectSse();
        }, 3500);
      }
    };
    const parsePayload = (ev) => {
      try {
        return JSON.parse(ev.data);
      } catch {
        return null;
      }
    };
    es.addEventListener("timeline_entry", (ev) => {
      const msg = parsePayload(ev);
      const entry = msg?.payload?.entry;
      const binding = msg?.payload?.binding;
      if (!entry?.sessionId) return;
      this.applyTimelineEntry(entry, binding ?? null);
    });
    es.addEventListener("timeline_updated", (ev) => {
      const msg = parsePayload(ev);
      const entry = msg?.payload?.entry;
      const binding = msg?.payload?.binding;
      if (!entry?.sessionId) return;
      this.applyTimelineEntry(entry, binding ?? null);
    });
    es.addEventListener("binding_updated", (ev) => {
      const msg = parsePayload(ev);
      const binding = msg?.payload?.binding;
      if (!binding) return;
      this.setState((s) => {
        const nextBindings = [
          binding,
          ...s.bindings.filter((b) => b.bindingKey !== binding.bindingKey)
        ];
        const prevDetail = s.sessionsById[binding.sessionId];
        const sessionsById = prevDetail ? { ...s.sessionsById, [binding.sessionId]: { ...prevDetail, binding } } : s.sessionsById;
        return { ...s, bindings: nextBindings, sessionsById };
      });
    });
    es.addEventListener("bot_status", (ev) => {
      const msg = parsePayload(ev);
      const bot = msg?.payload?.bot;
      const deletedBotId = msg?.payload?.deletedBotId;
      if (deletedBotId) {
        this.setState((s) => ({ ...s, bots: s.bots.filter((b) => b.botId !== deletedBotId) }));
        return;
      }
      if (!bot) return;
      this.setState((s) => {
        const exists = s.bots.some((b) => b.botId === bot.botId);
        const bots = exists ? s.bots.map((b) => b.botId === bot.botId ? bot : b) : [...s.bots, bot];
        return { ...s, bots };
      });
    });
    es.addEventListener("qr_status", (ev) => {
      const msg = parsePayload(ev);
      if (msg?.payload) {
        this.setState((s) => ({ ...s, qrSession: msg.payload }));
      }
    });
    es.addEventListener("settings_updated", (ev) => {
      const msg = parsePayload(ev);
      if (msg?.payload?.settings) {
        this.setState((s) => ({ ...s, settings: msg.payload.settings }));
      }
    });
    es.addEventListener("aliases_updated", (ev) => {
      const msg = parsePayload(ev);
      if (Array.isArray(msg?.payload?.aliases)) {
        this.setState((s) => ({ ...s, aliases: msg.payload.aliases }));
      }
    });
    es.addEventListener("stickers_updated", () => {
      void this.refreshBootstrap();
    });
    for (const evtName of ["life_state_updated", "turn_cue_prepared", "delivery_settled", "outbox_updated", "outbox_enqueued"]) {
      es.addEventListener(evtName, (ev) => {
        const msg = parsePayload(ev);
        const sid = msg?.sessionId;
        if (typeof sid === "string" && sid && this.state.sessionsById[sid]) {
          void this.loadSession(sid, true);
        }
      });
    }
  }
  applyTimelineEntry(entry, binding) {
    this.setState((s) => {
      const prev = s.sessionsById[entry.sessionId];
      const existingList = prev?.timeline ?? [];
      const idx = existingList.findIndex((e) => e.id === entry.id);
      const nextList = idx >= 0 ? existingList.map((e, i) => i === idx ? entry : e) : [...existingList, entry].slice(-200);
      const nextDetail = prev ? { ...prev, binding: binding ?? prev.binding, timeline: nextList } : {
        sessionId: entry.sessionId,
        binding,
        bot: binding ? s.bots.find((b) => b.botId === binding.botId) ?? null : null,
        timeline: nextList,
        companionSnapshot: null,
        bridgeConnected: s.bridgeConnected
      };
      const nextBindings = binding ? [binding, ...s.bindings.filter((b) => b.bindingKey !== binding.bindingKey)] : s.bindings;
      return {
        ...s,
        bindings: nextBindings,
        sessionsById: { ...s.sessionsById, [entry.sessionId]: nextDetail }
      };
    });
  }
  async refreshBootstrap() {
    if (typeof fetch !== "function") return;
    this.setState((s) => ({ ...s, loading: !s.loaded, error: null }));
    try {
      const res = await apiJson("/bootstrap");
      if (!res?.ok) throw new Error(res?.error || "\u521D\u59CB\u5316\u52A0\u8F7D\u5931\u8D25");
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
        presets: res.presets ?? s.presets
      }));
    } catch (err) {
      this.setState((s) => ({
        ...s,
        loading: false,
        error: err instanceof Error ? err.message : String(err)
      }));
    }
  }
  async loadPsycheOverview() {
    if (typeof fetch !== "function") return;
    try {
      const res = await fetch("/api/companion/overview", { credentials: "same-origin" });
      if (!res.ok) return;
      const data = await res.json();
      this.setState((s) => ({ ...s, psycheOverview: data }));
    } catch {
    }
  }
  async loadSession(sessionId, force = false) {
    if (!sessionId || typeof fetch !== "function") return null;
    if (!force && this.loadingSessions.has(sessionId)) return this.state.sessionsById[sessionId] ?? null;
    this.loadingSessions.add(sessionId);
    try {
      const res = await apiJson(`/session?sessionId=${encodeURIComponent(sessionId)}`);
      if (!res?.ok) return null;
      const detail = {
        sessionId: res.sessionId,
        binding: res.binding ?? null,
        bot: res.bot ?? null,
        timeline: Array.isArray(res.timeline) ? res.timeline : [],
        companionSnapshot: res.companionSnapshot ?? null,
        bridgeConnected: Boolean(res.bridgeConnected)
      };
      this.setState((s) => ({
        ...s,
        sessionsById: { ...s.sessionsById, [sessionId]: detail }
      }));
      return detail;
    } catch {
      return null;
    } finally {
      this.loadingSessions.delete(sessionId);
    }
  }
  async groupTrial(sessionId, payload) {
    const res = await apiJson("/session/group-trial", {
      method: "POST",
      body: JSON.stringify({ ...payload, sessionId })
    });
    if (!res?.ok) throw new Error(res?.error ?? "\u65E0\u6CD5\u8BFB\u53D6\u7FA4\u804A\u89C4\u5219");
    return res.result;
  }
  async sendMessage(payload) {
    const res = await apiJson("/session/send", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (res?.entry) {
      this.applyTimelineEntry(res.entry, this.state.sessionsById[payload.sessionId]?.binding ?? null);
    }
    return { ok: Boolean(res?.ok), error: res?.error };
  }
  async bindSession(payload) {
    const res = await apiJson("/session/bind", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (res?.ok) {
      await this.refreshBootstrap();
      await this.loadSession(payload.sessionId, true);
    }
    return { ok: Boolean(res?.ok), error: res?.error };
  }
  async updateBinding(bindingKey, patch) {
    await apiJson("/binding", {
      method: "PATCH",
      body: JSON.stringify({ bindingKey, ...patch })
    });
  }
  async resetBinding(bindingKey) {
    const res = await apiJson("/binding/reset", {
      method: "POST",
      body: JSON.stringify({ bindingKey })
    });
    if (res?.ok && res.binding) {
      await this.refreshBootstrap();
      await this.loadSession(res.binding.sessionId, true);
      return res.binding;
    }
    return null;
  }
  async saveBot(payload) {
    const res = await apiJson("/bots", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    if (res?.ok) await this.refreshBootstrap();
    return { ok: Boolean(res?.ok), error: res?.error };
  }
  async deleteBot(botId) {
    await apiJson(`/bots/${encodeURIComponent(botId)}`, { method: "DELETE" });
    await this.refreshBootstrap();
  }
  async startBot(botId) {
    const res = await apiJson(`/bots/${encodeURIComponent(botId)}/start`, { method: "POST" });
    await this.refreshBootstrap();
    return { ok: Boolean(res?.ok), error: res?.error };
  }
  async stopBot(botId) {
    await apiJson(`/bots/${encodeURIComponent(botId)}/stop`, { method: "POST" });
    await this.refreshBootstrap();
  }
  async startQrLogin() {
    const res = await apiJson("/qq/qr/start", { method: "POST" });
    if (res?.qrSession) {
      this.setState((s) => ({ ...s, qrSession: res.qrSession }));
      return res.qrSession;
    }
    return null;
  }
  async cancelQrLogin() {
    const res = await apiJson("/qq/qr/cancel", { method: "POST" });
    if (res?.qrSession) {
      this.setState((s) => ({ ...s, qrSession: res.qrSession }));
    }
  }
  async saveAlias(payload) {
    await apiJson("/aliases", { method: "POST", body: JSON.stringify(payload) });
    await this.refreshBootstrap();
  }
  async deleteAlias(key) {
    await apiJson(`/aliases?key=${encodeURIComponent(key)}`, { method: "DELETE" });
    await this.refreshBootstrap();
  }
  async uploadSticker(payload) {
    const res = await apiJson("/stickers", { method: "POST", body: JSON.stringify(payload) });
    if (res?.ok) await this.refreshBootstrap();
    return { ok: Boolean(res?.ok), error: res?.error, duplicate: res?.duplicate, warning: res?.warning };
  }
  async deleteSticker(stickerId) {
    await apiJson(`/stickers/${encodeURIComponent(stickerId)}`, { method: "DELETE" });
    await this.refreshBootstrap();
  }
  async enqueueOutbox(payload) {
    const res = await apiJson("/outbox/enqueue", { method: "POST", body: JSON.stringify(payload) });
    if (payload.sessionId) await this.loadSession(payload.sessionId, true);
    return { ok: Boolean(res?.ok), error: res?.error };
  }
  async flushOutbox(sessionId) {
    await apiJson("/outbox/flush", { method: "POST" });
    if (sessionId) await this.loadSession(sessionId, true);
  }
  async withdrawOutbox(messageId, sessionId) {
    await apiJson("/outbox/withdraw", { method: "POST", body: JSON.stringify({ messageId }) });
    if (sessionId) await this.loadSession(sessionId, true);
  }
  async updateSettings(patch) {
    const res = await apiJson("/settings", { method: "PATCH", body: JSON.stringify(patch) });
    if (res?.settings) {
      this.setState((s) => ({ ...s, settings: res.settings }));
    }
  }
};
var imStore = new CompanionImClientStore();

// src/client/media.ts
var h = React.createElement;
var label = (name2, control) => h("label", { className: "cim-mm-field" }, name2, control);
var hint = (message) => h("div", { className: "cim-mm-help" }, message);
var notice = (message) => message && h("div", { className: "cim-mm-notice", role: "status" }, message);
function toggle(name2, checked, change, key = name2) {
  return h("label", { key, className: "cim-mm-toggle" }, h("input", {
    type: "checkbox",
    checked,
    onChange: (ev) => change(ev.target.checked)
  }), name2);
}
function field(name2, value, change, placeholder = "", secret = false) {
  return label(name2, h("input", {
    className: "cim-input",
    type: secret ? "password" : "text",
    autoComplete: secret ? "new-password" : "off",
    value,
    placeholder,
    spellCheck: false,
    onChange: (e) => change(e.target.value)
  }));
}
function select(name2, value, options, change) {
  return label(name2, h(
    "select",
    {
      className: "cim-select",
      value,
      onChange: (ev) => change(ev.target.value)
    },
    Object.entries(options).map(([key, desc]) => h("option", { key, value: key }, desc))
  ));
}
function button(name2, click, variant = "", disabled = false) {
  return h("button", { type: "button", disabled, onClick: click, className: "cim-btn " + variant }, name2);
}
function MultimodalPanel({ bindings, dryRun }) {
  const [draft, setDraft] = React.useState();
  const [catalog, setCatalog] = React.useState();
  const [stats, setStats] = React.useState();
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [page, setPage] = React.useState("vision");
  const groups = bindings.filter((b) => b.conversationType === "group" && b.platform === "qq_official");
  const sync = async (save) => {
    setBusy(true);
    try {
      const payload = draft && { ...draft, collectGroups: draft.collectGroups.filter((id) => groups.some((g) => g.bindingKey === id)) };
      const result = await apiJson("/multimodal", save ? { method: "PATCH", body: JSON.stringify(payload) } : {});
      if (!result.ok) return setMessage(result.error || "\u64CD\u4F5C\u5931\u8D25");
      setDraft(result.config);
      setStats(result.stats);
      setCatalog(result.catalog);
      setDirty(false);
      setMessage(save ? "\u8BBE\u7F6E\u5DF2\u4FDD\u5B58\uFF0C\u4ECE\u4E0B\u4E00\u6B21\u6D88\u606F\u751F\u6548\u3002" : "");
    } catch {
      setMessage("\u6682\u65F6\u65E0\u6CD5\u8FDE\u63A5 IM \u670D\u52A1\u3002");
    } finally {
      setBusy(false);
    }
  };
  React.useEffect(() => {
    void sync(false);
  }, []);
  if (!draft) return h(
    "div",
    { className: "cim-card" },
    message || "\u6B63\u5728\u8BFB\u53D6\u591A\u6A21\u6001\u8BBE\u7F6E\u2026",
    message && button("\u91CD\u8BD5", () => void sync(false), "", busy)
  );
  const d = draft;
  const patch = (change) => {
    setDraft((old) => old && { ...old, ...change });
    setDirty(true);
    setMessage("");
  };
  const option = (title, key, values) => select(title, String(d[key]), values, (v) => patch({ [key]: v }));
  const slider = (title, key, min = 0, max = 100) => label(title + " \xB7 " + d[key] + (key === "dailyLimit" ? " \u5F20" : "%"), h("input", {
    type: "range",
    min,
    max,
    value: d[key],
    onChange: (ev) => patch({ [key]: Number(ev.target.value) })
  }));
  const secret = (key, saved) => h(
    "div",
    { className: "cim-mm-secret" },
    field(
      "\u63A5\u53E3\u5BC6\u94A5",
      d[key] ?? "",
      (v) => patch({ [key]: v || void 0 }),
      d[key] === "" ? "\u4FDD\u5B58\u540E\u6E05\u9664" : saved ? "\u5DF2\u4FDD\u5B58\uFF0C\u7559\u7A7A\u4FDD\u7559" : "\u672C\u5730\u670D\u52A1\u53EF\u7559\u7A7A",
      true
    ),
    saved && button(d[key] === "" ? "\u64A4\u9500\u6E05\u9664" : "\u6E05\u9664", () => patch({ [key]: d[key] === "" ? void 0 : "" }), "sm")
  );
  const pair2 = (...children) => h("div", { className: "cim-mm-pair" }, ...children);
  const card2 = (title, ...children) => h(
    "section",
    { className: "cim-card cim-mm-card" },
    h("h3", null, title),
    ...children
  );
  const channel = d.speechProvider;
  const selected = d.languageMode === "translate" ? [d.targetLanguage] : d.readLanguages;
  const routeKey = (route) => route ? JSON.stringify([route.provider, route.model]) : "custom";
  const choose2 = (key) => {
    const vision = key === "visionRoute";
    const value = routeKey(d[key]);
    const options = { custom: "\u81EA\u5B9A\u4E49\u63A5\u53E3 \xB7 Chat Completions" };
    const models = catalog?.models.filter((m) => vision ? catalog.attachments && m.image : m.text) ?? [];
    for (const m of models) {
      const provider2 = m.providerName === m.provider ? m.provider : m.providerName + " (" + m.provider + ")";
      const model = m.name === m.model ? m.model : m.name + " (" + m.model + ")";
      options[routeKey(m)] = "DSH \xB7 " + provider2 + " / " + model + (!m.declared ? " \xB7 \u8F93\u5165\u80FD\u529B\u672A\u58F0\u660E" : "");
    }
    const missing = !(value in options);
    if (missing) options[value] = "\u4E0D\u53EF\u7528 \xB7 " + d[key]?.provider + " / " + d[key]?.model;
    return h(
      React.Fragment,
      null,
      select(vision ? "\u8BC6\u56FE\u6765\u6E90" : "\u7FFB\u8BD1\u6765\u6E90", value, options, (id) => {
        const m = models.find((row) => routeKey(row) === id);
        if (m || id === "custom") patch({ [key]: m ? { provider: m.provider, model: m.model } : null });
      }),
      missing && hint("\u8BF7\u91CD\u65B0\u9009\u62E9\u6A21\u578B\u3002\u4E0D\u53EF\u7528\u65F6\u4F1A\u6682\u505C\u6B64\u9879\u8C03\u7528\u3002")
    );
  };
  const custom = !d.visionRoute || !d.translationRoute;
  const chat = card2(
    "\u8BC6\u56FE\u4E0E\u7FFB\u8BD1\u63A5\u53E3",
    choose2("visionRoute"),
    choose2("translationRoute"),
    hint(!catalog?.ready ? "DSH \u6A21\u578B\u670D\u52A1\u6682\u4E0D\u53EF\u7528\u3002\u53EF\u4F7F\u7528\u81EA\u5B9A\u4E49\u63A5\u53E3\u3002" : !catalog.attachments ? "DSH \u9644\u4EF6\u670D\u52A1\u4E0D\u53EF\u7528\uFF0C\u6682\u65F6\u65E0\u6CD5\u4F7F\u7528 DSH \u8BC6\u56FE\u3002" : !catalog.models.some((m) => m.image) ? "\u6682\u65E0\u53EF\u7528\u7684 DSH \u8BC6\u56FE\u6A21\u578B\u3002\u8BF7\u5148\u5728 DSH \u8BBE\u7F6E\u4E2D\u4E3A\u6A21\u578B\u58F0\u660E\u56FE\u7247\u8F93\u5165\u3002" : "\u8BC6\u56FE\u53EA\u5217\u51FA DSH \u58F0\u660E\u652F\u6301\u56FE\u7247\u8F93\u5165\u7684\u6A21\u578B\u3002\u4FEE\u6539 DSH \u6A21\u578B\u540E\u53EF\u70B9\u300C\u91CD\u65B0\u8BFB\u53D6\u300D\u3002"),
    !!catalog?.unavailable && hint(catalog.unavailable + " \u4E2A\u4F9B\u5E94\u5546\u672A\u80FD\u8FD4\u56DE\u6A21\u578B\u5217\u8868\u3002"),
    custom && h(
      React.Fragment,
      null,
      field("\u6A21\u578B\u63A5\u53E3", d.chatUrl, (v) => patch({ chatUrl: v }), "https://\u2026/v1/chat/completions"),
      !d.visionRoute && field("\u8BC6\u56FE\u6A21\u578B", d.visionModel, (v) => patch({ visionModel: v }), "\u591A\u6A21\u6001\u6A21\u578B ID"),
      !d.translationRoute && field(
        "\u7FFB\u8BD1\u6A21\u578B",
        d.translationModel,
        (v) => patch({ translationModel: v }),
        d.visionRoute ? "\u6587\u672C\u6A21\u578B ID" : "\u9ED8\u8BA4\u590D\u7528\u81EA\u5B9A\u4E49\u8BC6\u56FE\u6A21\u578B"
      ),
      secret("chatKey", d.hasChatKey),
      hint("\u81EA\u5B9A\u4E49\u6A21\u578B\u5171\u7528\u6B64\u5730\u5740\u548C\u5BC6\u94A5\u3002\u66F4\u6362\u5730\u5740\u65F6\u9700\u91CD\u586B\u5BC6\u94A5\u3002\u8FDC\u7A0B\u4F7F\u7528 HTTPS\uFF0C\u672C\u673A\u652F\u6301\u56DE\u73AF\u5730\u5740\u3002")
    )
  );
  const day = stats?.daily;
  const library = card2(
    "\u4E0A\u4F20\u4E0E\u7FA4\u804A\u6536\u56FE",
    toggle("\u4E0A\u4F20\u540E\u81EA\u52A8\u8BC6\u522B\u6807\u7B7E", d.tagUploads, (v) => patch({ tagUploads: v })),
    hint("\u4EBA\u5DE5\u586B\u5199\u7684\u6807\u7B7E\u4F18\u5148\u3002\u53EF\u5728\u300C\u8868\u60C5\u5305\u4E0E\u522B\u540D\u5E93\u300D\u4FEE\u6539\u6807\u7B7E\u3001\u5BA1\u6838\u5019\u9009\u6216\u79FB\u9664\u8868\u60C5\u3002"),
    pair2(slider("\u81EA\u52A8\u901A\u8FC7\u7F6E\u4FE1\u5EA6", "confidence", 80), slider("\u6BCF\u65E5\u7FA4\u56FE\u8BC6\u522B\u603B\u91CF", "dailyLimit", 1, 200)),
    h("strong", null, "\u5141\u8BB8\u6536\u56FE\u7684\u7FA4 \xB7 " + d.collectGroups.length),
    hint("\u9009\u4E2D\u7FA4\u7684\u65B0\u56FE\u7247\u4F1A\u53D1\u9001\u7ED9\u8BC6\u56FE\u6A21\u578B\u3002\u901A\u8FC7\u7684\u8868\u60C5\u53EF\u7528\u4E8E\u5176\u4ED6\u7FA4\u804A\uFF0C\u79C1\u804A\u4E0D\u53EF\u7528\u3002\u505C\u7528\u6536\u56FE\u540E\uFF0C\u5DF2\u5165\u5E93\u8868\u60C5\u4ECD\u4FDD\u7559\u3002"),
    groups.length ? h("div", { className: "cim-mm-groups" }, groups.map((g) => toggle(g.title + " \xB7 " + g.botId, d.collectGroups.includes(g.bindingKey), (enabled) => patch({
      collectGroups: enabled ? [...d.collectGroups, g.bindingKey] : d.collectGroups.filter((id) => id !== g.bindingKey)
    }), g.bindingKey))) : hint("\u5C1A\u672A\u7ED1\u5B9A QQ \u7FA4\u3002\u5EFA\u7ACB\u7FA4\u804A\u4F1A\u8BDD\u540E\uFF0C\u7FA4\u540D\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002"),
    day ? h(
      "div",
      null,
      h("strong", null, day.day + " \xB7 UTC \u8BC6\u56FE\u5DF2\u7528 " + day.used + " \u6B21"),
      hint("\u81EA\u52A8\u5165\u5E93 " + day.ready + " \xB7 \u8F6C\u5165\u5F85\u5BA1 " + day.pending + " \xB7 \u975E\u8868\u60C5 " + day.notSticker + " \xB7 \u4E0D\u5B9C\u5171\u4EAB " + day.notShareable + " \xB7 \u4F4E\u7F6E\u4FE1 " + day.lowConfidence + " \xB7 \u7F3A\u6807\u7B7E " + day.untagged),
      hint("\u8C03\u7528\u5931\u8D25 " + day.failed + " \xB7 \u53D6\u6D88 " + day.cancelled + " \xB7 \u5904\u7406\u4E2D\u6216\u65E7\u7248\u672A\u8BB0\u5F55 " + day.unknown + "\u3002\u5317\u4EAC\u65F6\u95F4\u6BCF\u5929 08:00 \u91CD\u7F6E\uFF0C\u4EBA\u5DE5\u5BA1\u6838\u4E0D\u6539\u53D8\u9996\u6B21\u8BC6\u522B\u7EDF\u8BA1\u3002")
    ) : stats && hint("\u672C\u6B21\u8FD0\u884C\u622A\u81F3\u8BFB\u53D6\u65F6\u5DF2\u8BC6\u522B " + stats.checked + " \u5F20\uFF0C\u5165\u5E93\u6216\u5F85\u5BA1 " + stats.added + " \u5F20\uFF0C\u672A\u6536\u5F55 " + stats.skipped + " \u5F20\uFF0C\u5931\u8D25 " + stats.failed + " \u5F20\u3002")
  );
  const provider = card2(
    "\u8BED\u97F3\u5408\u6210\u670D\u52A1",
    toggle("\u81EA\u52A8\u5408\u6210\u8BED\u97F3", d.speechEnabled, (v) => patch({ speechEnabled: v })),
    select("\u63A5\u53E3\u534F\u8BAE", channel, providers, (v) => patch({
      speechProvider: v,
      speechUrl: "",
      speechKey: "",
      speechModel: "",
      voice: "",
      voices: {},
      emotions: false
    })),
    field(
      "\u5408\u6210\u63A5\u53E3",
      d.speechUrl,
      (v) => patch({ speechUrl: v }),
      {
        openai: "https://\u2026/v1/audio/speech",
        azure: "https://\u2026/cognitiveservices/v1",
        http: "https://\u2026/speak",
        gptSovits: "http://127.0.0.1:9880/tts"
      }[channel]
    ),
    secret("speechKey", d.hasSpeechKey),
    channel === "gptSovits" ? h(
      React.Fragment,
      null,
      field("\u53C2\u8003\u97F3\u9891\u8DEF\u5F84", d.reference, (v) => patch({ reference: v }), "\u5408\u6210\u670D\u52A1\u6240\u5728\u4E3B\u673A\u4E0A\u7684\u8DEF\u5F84"),
      option("\u53C2\u8003\u97F3\u9891\u8BED\u8A00", "referenceLanguage", languages),
      field("\u53C2\u8003\u97F3\u9891\u6587\u672C", d.referenceText, (v) => patch({ referenceText: v }))
    ) : h(
      React.Fragment,
      null,
      channel !== "azure" && field("\u8BED\u97F3\u6A21\u578B", d.speechModel, (v) => patch({ speechModel: v })),
      field("\u9ED8\u8BA4\u97F3\u8272", d.voice, (v) => patch({ voice: v }), channel === "azure" ? "zh-CN-XiaoxiaoNeural" : "\u97F3\u8272 ID"),
      h(
        "details",
        null,
        h("summary", null, "\u6309\u8BED\u8A00\u8BBE\u7F6E\u97F3\u8272"),
        selected.map((lang) => h("div", { key: lang }, field(
          languages[lang],
          d.voices[lang] || "",
          (voice) => patch({ voices: { ...d.voices, [lang]: voice } }),
          "\u6CBF\u7528\u9ED8\u8BA4\u97F3\u8272"
        )))
      )
    ),
    supportsEmotion(channel, d.speechModel) ? h(
      React.Fragment,
      null,
      toggle("\u5F53\u524D\u670D\u52A1\u548C\u97F3\u8272\u652F\u6301\u60C5\u7EEA", d.emotions, (v) => patch({ emotions: v })),
      hint(channel === "openai" ? "\u4EC5\u5728\u6A21\u578B\u652F\u6301 instructions \u65F6\u5F00\u542F\u3002\u9ED8\u8BA4\u4E0D\u6DFB\u52A0\u8BED\u6C14\u6307\u4EE4\u3002" : "\u5F00\u542F\u540E\u5C06 PsycheCore \u7684\u60C5\u7EEA\u6620\u5C04\u4E3A\u5408\u6210\u98CE\u683C\u3002\u6CA1\u6709\u5339\u914D\u65F6\u7701\u7565\u3002")
    ) : hint("\u5F53\u524D\u534F\u8BAE\u4E0D\u53D1\u9001\u60C5\u7EEA\u6807\u7B7E\u3002"),
    channel === "http" && hint("POST JSON \u5B57\u6BB5\u4E3A text\u3001language\u3001voice\u3001model\u3001format \u548C\u53EF\u9009\u7684 emotion\u3002\u8FD4\u56DE WAV \u6216 SILK \u4E8C\u8FDB\u5236\u3002")
  );
  const playback = card2(
    "\u89E6\u53D1\u4E0E\u6295\u9012",
    option("\u5141\u8BB8\u6717\u8BFB\u7684\u4F1A\u8BDD", "scope", { direct: "\u4EC5\u79C1\u804A", group: "\u4EC5\u7FA4\u804A", both: "\u7FA4\u804A\u548C\u79C1\u804A" }),
    slider("\u6BCF\u6B21\u56DE\u590D\u89E6\u53D1\u6982\u7387", "probability"),
    option("\u53D1\u9001\u5F62\u5F0F", "delivery", { both: "\u6587\u5B57\u548C\u8BED\u97F3", voice: "\u4EC5\u8BED\u97F3\uFF0C\u5931\u8D25\u65F6\u53D1\u539F\u6587" }),
    option("\u6717\u8BFB\u65B9\u5F0F", "languageMode", { original: "\u6309\u56DE\u590D\u539F\u6587\u8BED\u8A00\u6717\u8BFB", translate: "\u56FA\u5B9A\u8BED\u8A00\uFF0C\u5FC5\u8981\u65F6\u7FFB\u8BD1" }),
    d.languageMode === "translate" ? h(
      React.Fragment,
      null,
      option("\u76EE\u6807\u8BED\u79CD", "targetLanguage", languages),
      choose2("translationRoute"),
      hint("\u53EA\u7FFB\u8BD1\u5F85\u6717\u8BFB\u7684\u5185\u5BB9\uFF0C\u6587\u5B57\u4FDD\u7559\u539F\u6587\u3002" + (d.translationRoute ? "" : "\u81EA\u5B9A\u4E49\u63A5\u53E3\u5728\u300C\u8BC6\u56FE\u4E0E\u6536\u56FE\u300D\u4E2D\u914D\u7F6E\u3002"))
    ) : h(
      React.Fragment,
      null,
      h("strong", null, "\u89E6\u53D1\u8BED\u79CD"),
      h("div", { className: "cim-mm-langs" }, Object.keys(languages).map((lang) => toggle(languages[lang], d.readLanguages.includes(lang), (enabled) => patch({
        readLanguages: enabled ? [...d.readLanguages, lang] : d.readLanguages.filter((v) => v !== lang)
      })))),
      hint("\u6839\u636E\u6587\u5B57\u5B57\u7B26\u5224\u65AD\u8BED\u79CD\u3002\u7EAF\u6C49\u5B57\u6309\u4E2D\u6587\u5904\u7406\uFF0C\u7EAF\u62C9\u4E01\u5B57\u6BCD\u6309\u82F1\u8BED\u5904\u7406\u3002")
    ),
    hint("\u547D\u4E2D\u540E\u4EC5\u628A\u5F85\u6717\u8BFB\u7684\u56DE\u590D\u53D1\u7ED9\u5408\u6210\u670D\u52A1\u3002\u6BCF\u8F6E\u6700\u591A\u4E00\u6761\u8BED\u97F3\uFF0C\u957F\u6587\u3001\u7F51\u5740\u3001\u4EE3\u7801\u548C\u7EAF\u8868\u60C5\u8DF3\u8FC7\u3002")
  );
  return h(
    "div",
    { className: "cim-mm" },
    h(
      "div",
      { className: "cim-mm-toolbar" },
      h(
        "div",
        { className: "cim-mm-actions" },
        button("\u8BC6\u56FE\u4E0E\u6536\u56FE", () => setPage("vision"), page === "vision" ? "primary" : ""),
        button("\u8BED\u97F3\u4E0E\u7FFB\u8BD1", () => setPage("speech"), page === "speech" ? "primary" : "")
      ),
      h(
        "div",
        { className: "cim-mm-actions" },
        dirty && hint("\u672A\u4FDD\u5B58"),
        button("\u91CD\u65B0\u8BFB\u53D6", () => void sync(false), "", busy),
        button(busy ? "\u5904\u7406\u4E2D\u2026" : "\u4FDD\u5B58\u8BBE\u7F6E", () => void sync(true), "primary", busy || !dirty)
      )
    ),
    notice(message),
    dryRun && hint("\u5168\u5C40\u8BD5\u8FD0\u884C\u4E2D\uFF0C\u6536\u56FE\u3001\u8BC6\u56FE\u548C\u5408\u6210\u5747\u6682\u505C\u3002"),
    h(
      "fieldset",
      { disabled: busy, className: "cim-mm-columns" },
      page === "vision" ? chat : provider,
      page === "vision" ? library : playback
    )
  );
}
function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("\u56FE\u7247\u8BFB\u53D6\u5931\u8D25"));
    reader.readAsDataURL(file);
  });
}
function StickerGallery({ items }) {
  const [filter, setFilter] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [manual, setManual] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [id, setId] = React.useState("");
  const [tags, setTags] = React.useState("");
  const file = React.useRef(null);
  const selected = items.find((item) => item.stickerId === id);
  const pending = items.filter((item) => item.status === "pending").length;
  const active = items.filter((s) => (filter === "all" || (filter === "pending" ? s.status === "pending" : filter === "group" ? s.source === "group" : s.source !== "group")) && [s.tag, ...s.tags ?? []].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const run = async (fn) => {
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch {
      setMessage("\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 IM \u670D\u52A1\u548C\u56FE\u7247\u3002");
    } finally {
      setBusy(false);
    }
  };
  const upload = async (files) => {
    let added = 0, repeated = 0, failed = 0;
    let warning = "";
    for (const image of files) {
      if (image.size > 8 * 1024 * 1024) {
        failed++;
        warning = "\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 8 MiB\u3002";
        continue;
      }
      const res = await imStore.uploadSticker({ tag: manual, dataBase64: await toDataUrl(image), fileName: image.name });
      if (!res.ok) failed++;
      else if (res.duplicate) repeated++;
      else added++;
      warning = res.error || res.warning || warning;
    }
    setMessage("\u65B0\u589E " + added + " \u5F20\uFF0C\u91CD\u590D " + repeated + " \u5F20\uFF0C\u5931\u8D25 " + failed + " \u5F20\u3002" + warning);
    if (!failed) setManual("");
  };
  const update = (action) => run(async () => {
    const url = "/stickers/" + encodeURIComponent(id);
    const res = action === "suggest" ? await apiJson(url + "/suggest", { method: "POST" }) : action === "delete" ? await apiJson(url, { method: "DELETE" }) : await apiJson(url, { method: "PATCH", body: JSON.stringify({ tags, approve: action === "approve" }) });
    if (!res.ok) return setMessage(res.error || "\u64CD\u4F5C\u5931\u8D25");
    if (action === "suggest") {
      setTags(res.tags.join("\uFF0C"));
      setMessage("\u6A21\u578B\u5EFA\u8BAE\u5DF2\u586B\u5165\u7F16\u8F91\u6846\uFF0C\u4FDD\u5B58\u540E\u751F\u6548\u3002");
      return;
    }
    await imStore.refreshBootstrap();
    setId("");
    setMessage(action === "delete" ? "\u5DF2\u79FB\u9664\u8868\u60C5\u3002" : action === "approve" ? "\u5DF2\u901A\u8FC7\u5BA1\u6838\u3002" : "\u6807\u7B7E\u5DF2\u4FDD\u5B58\u3002");
  });
  return h(
    "div",
    { className: "cim-card cim-mm-card" },
    h("h3", null, "\u8868\u60C5\u5305\u5E93 \xB7 " + items.length),
    hint("\u5728\u300C\u591A\u6A21\u6001\u300D\u5F00\u542F\u8BC6\u56FE\u540E\u53EF\u76F4\u63A5\u4E0A\u4F20\u3002\u9996\u4E2A\u6807\u7B7E\u7528\u4E8E\u5C55\u793A\uFF0C\u5176\u4ED6\u6807\u7B7E\u4E5F\u80FD\u5339\u914D\u3002\u7FA4\u804A\u6536\u96C6\u7684\u8868\u60C5\u4EC5\u4F9B\u7FA4\u804A\u5171\u4EAB\u3002"),
    h(
      "div",
      { className: "cim-mm-actions" },
      h("input", {
        className: "cim-input",
        "aria-label": "\u4E0A\u4F20\u65F6\u6307\u5B9A\u6807\u7B7E",
        placeholder: "\u53EF\u9009\u6807\u7B7E\uFF0C\u7528\u9017\u53F7\u5206\u9694",
        value: manual,
        onChange: (e) => setManual(e.target.value)
      }),
      h("input", {
        ref: file,
        hidden: true,
        type: "file",
        accept: "image/jpeg,image/png,image/gif,image/webp",
        multiple: true,
        onChange: (ev) => {
          const files = Array.from(ev.target.files ?? []);
          ev.target.value = "";
          if (files.length) void run(() => upload(files));
        }
      }),
      button(busy ? "\u5904\u7406\u4E2D\u2026" : "\u4E0A\u4F20\u8868\u60C5", () => file.current?.click(), "primary", busy)
    ),
    h(
      "div",
      { className: "cim-mm-actions" },
      h("input", {
        className: "cim-input",
        type: "search",
        "aria-label": "\u641C\u7D22\u6807\u7B7E",
        placeholder: "\u641C\u7D22\u6807\u7B7E",
        value: query,
        onChange: (e) => setQuery(e.target.value)
      }),
      h(
        "select",
        {
          className: "cim-select",
          "aria-label": "\u7B5B\u9009\u8868\u60C5",
          value: filter,
          onChange: (e) => setFilter(e.target.value)
        },
        h("option", { value: "all" }, "\u5168\u90E8\u8868\u60C5"),
        h("option", { value: "pending" }, "\u5F85\u5BA1\u6838 \xB7 " + pending),
        h("option", { value: "group" }, "\u7FA4\u804A\u6536\u96C6"),
        h("option", { value: "upload" }, "\u624B\u52A8\u4E0A\u4F20")
      )
    ),
    notice(message),
    selected && h(
      "section",
      { className: "cim-mm-editor" },
      h("img", { src: selected.assetUrl, alt: selected.tag }),
      h(
        "div",
        null,
        hint((selected.source === "group" ? "\u7FA4\u804A\u5171\u4EAB" : "\u624B\u52A8\u4E0A\u4F20") + (selected.confidence != null ? " \xB7 \u8BC6\u56FE\u7F6E\u4FE1\u5EA6 " + Math.round(selected.confidence * 100) + "%" : "") + (selected.edited ? " \xB7 \u5DF2\u7F16\u8F91" : "") + (selected.status === "pending" ? " \xB7 \u5F85\u5BA1\u6838" : " \xB7 \u53EF\u7528")),
        field("\u6807\u7B7E", tags, setTags, "\u4F8B\u5982 \u5F00\u5FC3\uFF0C\u51FB\u638C\uFF0C\u5E86\u795D"),
        h(
          "div",
          { className: "cim-mm-actions" },
          selected.status === "pending" && button("\u901A\u8FC7\u5E76\u5165\u5E93", () => void update("approve"), "sm primary", busy || !tags.trim()),
          button("\u4FDD\u5B58\u6807\u7B7E", () => void update("save"), "sm", busy || !tags.trim()),
          button("\u91CD\u65B0\u8BC6\u522B", () => void update("suggest"), "sm", busy),
          button("\u5220\u9664", () => {
            if (window.confirm("\u79FB\u9664\u8FD9\u5F20\u8868\u60C5\u5E76\u963B\u6B62\u81EA\u52A8\u91CD\u590D\u6536\u96C6\uFF1F")) void update("delete");
          }, "sm danger", busy),
          button("\u5173\u95ED", () => setId(""), "sm", busy)
        )
      )
    ),
    !active.length && hint("\u8FD9\u91CC\u8FD8\u6CA1\u6709\u5339\u914D\u7684\u8868\u60C5\u3002"),
    h("div", { className: "cim-mm-grid" }, active.map((s) => h(
      "button",
      {
        type: "button",
        className: "cim-mm-tile",
        key: s.stickerId,
        disabled: busy,
        "aria-pressed": id === s.stickerId,
        onClick: () => {
          setId(s.stickerId);
          setTags((s.tags ?? [s.tag]).join("\uFF0C"));
          setMessage("");
        }
      },
      h("img", { src: s.assetUrl, alt: s.tag, loading: "lazy" }),
      h("span", null, s.tag),
      h("small", null, s.status === "pending" ? "\u5F85\u5BA1\u6838" : s.source === "group" ? "\u7FA4\u804A\u5171\u4EAB" : "\u624B\u52A8\u4E0A\u4F20")
    )))
  );
}

// src/client/group-audit.ts
var React2 = __toESM(require("react"), 1);
var h2 = React2.createElement;
var status = {
  delivered: "\u5B8C\u6574\u9001\u8FBE",
  interrupted: "\u6295\u9012\u4E2D\u65AD",
  failed: "\u6295\u9012\u5931\u8D25",
  withheld: "\u63AA\u8F9E\u62E6\u622A",
  silent: "\u9759\u9ED8",
  dry_run: "\u8BD5\u8FD0\u884C",
  local: "\u4EC5\u672C\u5730",
  admitted: "\u672A\u89C1\u8349\u7A3F",
  drafted: "\u672A\u89C1\u56DE\u6267",
  unknown: "\u65E0\u6CD5\u786E\u8BA4"
};
var purpose = {
  choice: "\u5F81\u6C42\u9009\u62E9\u5EFA\u8BAE",
  company: "\u5E0C\u671B\u6709\u4EBA\u966A\u4F34",
  celebrate: "\u5E86\u795D",
  share: "\u65E5\u5E38\u5206\u4EAB",
  topic: "\u5171\u540C\u8BDD\u9898",
  requested_image: "\u5BF9\u65B9\u8865\u56FE",
  shared_image: "\u5206\u4EAB\u56FE\u7247",
  repair: "\u7EA0\u6B63\u81EA\u5DF1\u7684\u56DE\u590D",
  term: "\u8BF7\u6559\u7FA4\u5185\u7528\u8BED",
  open_group_hook: "\u5411\u5168\u7FA4\u63D0\u95EE",
  implicit_question_or_problem: "\u9690\u542B\u95EE\u9898\u6216\u6C42\u52A9",
  related_group_followup: "\u8BDD\u9898\u5EF6\u7EED",
  confirmed_conversation_followup: "\u5DF2\u9001\u8FBE\u540E\u7684\u8FFD\u95EE",
  substantive_group_context: "\u6709\u4E0A\u4E0B\u6587\u7684\u8BA8\u8BBA",
  engaging_topic: "\u5F00\u653E\u8BA8\u8BBA",
  open_question_or_help: "\u63D0\u95EE\u6216\u6C42\u52A9",
  threshold: "\u8FBE\u5230\u53C2\u4E0E\u9608\u503C"
};
var actions = {
  inform: "\u8865\u5145\u4FE1\u606F",
  perspective: "\u63D0\u4F9B\u89C2\u70B9",
  ask: "\u8FFD\u95EE\u7EC6\u8282",
  acknowledge: "\u7B80\u77ED\u56DE\u5E94",
  support: "\u966A\u4F34\u503E\u542C",
  repair: "\u81EA\u6211\u7EA0\u6B63",
  observe: "\u65C1\u542C"
};
var labels = { invitation: "\u57FA\u7840\u5206", relevance: "\u76F8\u5173\u6027", value: "\u8D21\u732E", fit: "\u8BED\u6C14\u9002\u914D", interruption: "\u6253\u65AD\u98CE\u9669", judgement: "\u8BC4\u4EF7\u98CE\u9669" };
var feedback = { confirmed: "\u5F15\u7528\u786E\u8BA4", corrected: "\u5F15\u7528\u7EA0\u6B63", positive: "\u80AF\u5B9A\u8868\u8FBE", negative: "\u53CD\u5BF9\u8868\u8FBE" };
var num = (v) => typeof v === "number" && Number.isFinite(v) ? String(Number(v.toFixed(3))) : "\u2014";
function deliveredPreview(detail, item) {
  const binding = detail.binding;
  if (!binding || binding.sessionId !== detail.sessionId || binding.conversationType !== "group" || !item.here || item.status !== "delivered" || !item.planId) return;
  const matches = detail.timeline.filter((e) => e.sessionId === detail.sessionId && e.bindingKey === binding.bindingKey && e.conversationType === "group" && e.direction === "outbound" && e.planId === item.planId);
  if (matches.length !== 1) return;
  const row = matches[0];
  if (row.status !== "sent" || !row.deliveredAtIso || !row.bubbles.length || row.bubbles.length !== item.sent || !row.bubbles.every((b) => b.delivered === true)) return;
  return row.bubbles.map((b) => b.kind === "text" ? b.text : b.kind === "voice" ? "[\u8BED\u97F3]" : b.kind === "sticker" ? "[\u8868\u60C5]" : b.kind === "image" ? "[\u56FE\u7247]" : "[\u6587\u4EF6]").join(" ").trim();
}
function GroupAudit({ audit, detail }) {
  const { counts: c } = audit;
  const muted = (s) => h2("div", { className: "cim-muted-text" }, s);
  return h2(
    "details",
    { style: { minWidth: 0, overflowWrap: "anywhere" } },
    h2("summary", { style: { cursor: "pointer" } }, "\u4E3B\u52A8\u63D2\u8BDD\u653E\u884C\u8BB0\u5F55 \xB7 " + audit.total + " \u6B21\u653E\u884C\uFF0C" + c.delivered + " \u6B21\u5B8C\u6574\u9001\u8FBE"),
    muted("\u6309\u5F53\u524D\u8303\u56F4\u6700\u8FD1 100 \u6B21\u653E\u884C\u7EDF\u8BA1\uFF0C\u6392\u9664\u70B9\u540D\u548C\u4E3B\u52A8\u8054\u7CFB\u3002\u53EA\u5C55\u793A\u65B0\u7248\u5F00\u59CB\u8BB0\u5F55\u7684\u4E8B\u4EF6\u3002"),
    h2(
      "div",
      { style: { display: "flex", gap: 5, flexWrap: "wrap", marginBlock: 8 } },
      ...Object.entries(status).filter(([key]) => c[key]).map(([key, title]) => h2("span", { key, className: "cim-tag" }, title + " " + c[key]))
    ),
    muted("\u5176\u4E2D " + audit.trimmed + " \u6761\u8349\u7A3F\u5220\u53BB\u4E86\u672B\u5C3E\u8BC4\u4EF7\u3002\u4E0B\u65B9\u5C55\u793A\u6700\u8FD1 " + audit.items.length + " \u6761\u3002"),
    ...audit.items.map((e, i) => {
      const preview = deliveredPreview(detail, e);
      return h2(
        "details",
        { key: e.at + i, style: { marginBlock: 8, borderTop: "1px solid #8884", paddingTop: 6 } },
        h2("summary", { style: { cursor: "pointer" } }, new Date(e.at).toLocaleString() + " \xB7 " + (purpose[e.purpose] ?? "\u8FBE\u5230\u53C2\u4E0E\u9608\u503C") + " \xB7 " + status[e.status] + (e.trimmed ? " \xB7 \u5DF2\u88C1\u526A" : "")),
        h2("div", null, "\u53C2\u4E0E\u5206 " + num(e.score) + " / \u5F53\u65F6\u9608\u503C " + num(e.threshold) + " \xB7 " + e.backend + (e.fallback ? "\uFF08\u56DE\u9000\uFF09" : "")),
        e.strategy && h2("div", null, "\u5EFA\u8BAE" + actions[e.strategy] + " \xB7 " + (e.action ? "\u63D0\u793A\u5DF2\u6CE8\u5165 \xB7 " + actions[e.action] : "\u672A\u786E\u8BA4\u6CE8\u5165\u52A8\u4F5C\u63D0\u793A")),
        e.metrics && muted(Object.entries(labels).map(([k, v]) => v + " " + num(e.metrics?.[k])).join("\u3000")),
        e.corroborated != null && muted("\u91C7\u7EB3\u76F8\u4E92\u5370\u8BC1\u7684\u89C4\u5219\u5206 " + num(e.corroborated)),
        !!e.samples && muted("\u8BE5\u52A8\u4F5C\u6709\u6548\u53CD\u9988 " + e.samples + " \u6761\uFF0C\u672C\u6B21\u4FEE\u6B63 " + num(e.learned)),
        e.reserve && muted("\u665A\u95F4\u9884\u7559\u5904\u4E8E\u89C2\u5BDF\u6A21\u5F0F\uFF0C\u542F\u7528\u540E\u8BE5\u6761\u4F1A\u88AB\u9884\u7559\u89C4\u5219\u62E6\u622A\u3002"),
        e.sent != null && muted("\u6295\u9012 " + e.sent + " / " + e.total + " \u6BB5" + (e.status === "failed" ? " \xB7 " + e.code : "")),
        e.feedback && muted("\u540E\u7EED\u53CD\u9988 \xB7 " + feedback[e.feedback]),
        preview ? h2("blockquote", { style: { margin: "6px 0", paddingLeft: 9, borderLeft: "2px solid currentColor", whiteSpace: "pre-wrap" } }, preview) : e.status === "delivered" && muted(e.here ? "\u5F53\u524D\u65F6\u95F4\u7EBF\u6CA1\u6709\u53EF\u552F\u4E00\u6838\u5BF9\u7684\u539F\u6587\u3002" : "\u5176\u4ED6\u4F1A\u8BDD\u53EA\u663E\u793A\u7EDF\u8BA1\u548C\u51B3\u7B56\u3002")
      );
    })
  );
}

// src/client/components.ts
var h3 = React3.createElement;
function useImStore() {
  return React3.useSyncExternalStore(
    imStore.subscribe,
    imStore.getSnapshot,
    imStore.getSnapshot
  );
}
function CompanionImIcon(props) {
  const size = props.size ?? 18;
  return h3(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.9,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true
    },
    h3("path", {
      d: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
    }),
    h3("circle", { cx: "9.5", cy: "11.5", r: "0.9", fill: "currentColor" }),
    h3("circle", { cx: "14.5", cy: "11.5", r: "0.9", fill: "currentColor" })
  );
}
function formatTime(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return "";
  }
}
function statusBadge(entry) {
  if (entry.source === "proactive_outbox") {
    if (entry.status === "dry_run") return h3("span", { className: "cim-tag info" }, "\u4E3B\u52A8\u642D\u8BDD \xB7 \u8BD5\u8FD0\u884C");
    if (entry.status === "failed") return h3("span", { className: "cim-tag err" }, "\u4E3B\u52A8\u642D\u8BDD \xB7 \u53D1\u9001\u5931\u8D25");
    return h3("span", { className: "cim-tag purple" }, "\u4E3B\u52A8\u642D\u8BDD");
  }
  if (entry.status === "skipped") {
    return h3("span", { className: "cim-tag" }, `\u5DF2\u9759\u9ED8(${entry.skipReason ?? "\u95E8\u63A7"})`);
  }
  if (entry.status === "interrupted") {
    return h3("span", { className: "cim-tag warn" }, "\u63D2\u8BDD\u622A\u65AD");
  }
  if (entry.status === "dry_run") {
    return h3("span", { className: "cim-tag info" }, "\u8BD5\u8FD0\u884C");
  }
  if (entry.status === "failed") {
    return h3("span", { className: "cim-tag err", title: entry.errorText ?? "" }, "\u53D1\u9001\u5931\u8D25");
  }
  if (entry.status === "pending") {
    return h3("span", { className: "cim-tag info" }, "\u5206\u6761\u53D1\u9001\u4E2D\u2026");
  }
  if (entry.source === "dsh_web") {
    return h3("span", { className: "cim-tag" }, "DSH");
  }
  return null;
}
function TimelineBubbleList(props) {
  const endRef = React3.useRef(null);
  React3.useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [props.timeline.length]);
  if (!props.timeline.length) {
    return h3(
      "div",
      { className: "cim-chat-stream", style: { justifyContent: "center", alignItems: "center", opacity: 0.72 } },
      h3("div", { style: { textAlign: "center", maxWidth: 260, fontSize: 12.5 } }, props.emptyHint ?? "\u8FD8\u6CA1\u6709\u6D88\u606F\u8BB0\u5F55\u3002\u5728\u4E0B\u65B9\u53D1\u9001\u6D88\u606F\u6216\u7B49\u5F85 QQ \u5165\u7AD9\u5373\u53EF\u5B9E\u65F6\u770B\u5230\u6C14\u6CE1\u6D41\u3002")
    );
  }
  return h3(
    "div",
    { className: "cim-chat-stream" },
    props.timeline.map((entry) => {
      const rowCls = [
        "cim-msg-row",
        entry.direction === "outbound" ? "outbound" : "inbound",
        entry.source === "proactive_outbox" ? "proactive" : "",
        entry.status === "skipped" ? "skipped" : ""
      ].filter(Boolean).join(" ");
      const avatarChar = (entry.senderName || (entry.direction === "outbound" ? "\u4F34" : "\u53CB")).slice(0, 1);
      return h3(
        "div",
        { key: entry.id, className: rowCls },
        h3("div", { className: "cim-avatar", title: entry.senderName }, avatarChar),
        h3(
          "div",
          { className: "cim-msg-col" },
          h3(
            "div",
            { className: "cim-msg-meta" },
            h3("span", { title: entry.senderNameSource ? {
              manual: "\u624B\u52A8\u522B\u540D",
              self: "\u672C\u4EBA\u6307\u5B9A\u7684\u79F0\u547C",
              card: "\u672C\u7FA4\u540D\u7247",
              peers: "\u672C\u7FA4\u591A\u4F4D\u6210\u5458\u7684\u5171\u540C\u79F0\u547C",
              account: "\u8D26\u53F7\u6635\u79F0",
              fallback: "\u672A\u6536\u5230\u6635\u79F0"
            }[entry.senderNameSource] + (entry.groupCardPresent ? " \xB7 \u672C\u6761\u6536\u5230 QQ \u7FA4\u540D\u7247" : "") : void 0 }, entry.senderName),
            h3("span", null, formatTime(entry.createdAt)),
            entry.moodDesc ? h3("span", { className: "cim-tag" }, entry.moodDesc) : null,
            statusBadge(entry)
          ),
          entry.bubbles.map((b, idx) => {
            if (b.kind === "image" || b.kind === "sticker") {
              return h3(
                "div",
                { key: idx, className: "cim-bubble", style: { padding: 6 } },
                b.assetUrl ? h3("img", {
                  className: "cim-bubble-img",
                  src: b.assetUrl,
                  alt: b.tag ?? b.text ?? "\u56FE\u7247"
                }) : h3("span", null, b.kind === "sticker" ? `[\u8868\u60C5:${b.tag ?? ""}]` : "[\u56FE\u7247]"),
                b.tag ? h3("div", { className: "cim-muted-text", style: { marginTop: 3 } }, `#${b.tag}`) : null
              );
            }
            if (b.kind === "voice") {
              return h3(
                "div",
                { key: idx, className: "cim-bubble cim-bubble-voice" },
                h3("span", null, "\u{1F399}\uFE0F"),
                b.assetUrl ? h3("audio", { controls: true, src: b.assetUrl, style: { height: 28, maxWidth: 180 } }) : h3("span", null, b.text || "[\u8BED\u97F3\u6D88\u606F]")
              );
            }
            if (b.kind === "file") {
              return h3(
                "div",
                { key: idx, className: "cim-bubble" },
                b.assetUrl ? h3("a", { href: b.assetUrl, target: "_blank", rel: "noreferrer", style: { color: "#38bdf8" } }, `\u{1F4CE} ${b.fileName ?? "\u6587\u4EF6"}`) : `\u{1F4CE} ${b.fileName ?? "\u6587\u4EF6"}`
              );
            }
            return h3(
              "div",
              {
                key: idx,
                className: "cim-bubble",
                style: b.delivered === false ? { opacity: 0.65 } : void 0
              },
              b.text ?? ""
            );
          }),
          entry.errorText ? h3("div", { style: { fontSize: 11, color: entry.status === "sent" ? "inherit" : "#f87171" } }, entry.errorText) : null
        )
      );
    }),
    h3("div", { ref: endRef })
  );
}
function ImComposerBar(props) {
  const [text, setText] = React3.useState("");
  const [mode, setMode] = React3.useState("to_agent");
  const [deliverToQq, setDeliverToQq] = React3.useState(Boolean(props.binding?.syncEnabled));
  const [showStickers, setShowStickers] = React3.useState(false);
  const available = props.stickers.filter((sticker) => canSendSticker(sticker, props.binding?.conversationType));
  const [sending, setSending] = React3.useState(false);
  const [notice2, setNotice] = React3.useState(null);
  const fileInputRef = React3.useRef(null);
  React3.useEffect(() => {
    setDeliverToQq(Boolean(props.binding?.syncEnabled));
  }, [props.binding?.bindingKey, props.binding?.syncEnabled]);
  const doSend = async (extra) => {
    if (sending) return;
    if (!text.trim() && !extra?.stickerId && !extra?.imageBase64) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await imStore.sendMessage({
        sessionId: props.sessionId,
        text: text.trim() || void 0,
        mode,
        deliverToQq,
        ...extra
      });
      if (res.ok) {
        setText("");
        setShowStickers(false);
        if (res.error) setNotice(res.error);
        props.onSent?.();
      } else {
        setNotice(res.error ?? "\u53D1\u9001\u5931\u8D25");
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };
  const handleImagePick = (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (dataUrl) {
        void doSend({ imageBase64: dataUrl, imageName: file.name });
      }
    };
    reader.readAsDataURL(file);
  };
  return h3(
    "div",
    { className: "cim-composer" },
    showStickers ? h3(
      "div",
      { className: "cim-card", style: { padding: 8, maxHeight: 150, overflowY: "auto" } },
      available.length === 0 ? h3("div", { className: "cim-muted-text" }, "\u8868\u60C5\u5E93\u4E3A\u7A7A\uFF0C\u8BF7\u5728\u300C\u4F34\u4FA3 IM \u5DE5\u4F5C\u53F0 \u2192 \u8868\u60C5\u5305\u5E93\u300D\u4E0A\u4F20\u5E38\u7528\u8868\u60C5\u3002") : h3(
        "div",
        { className: "cim-sticker-grid" },
        available.map(
          (stk) => h3(
            "button",
            {
              key: stk.stickerId,
              type: "button",
              className: "cim-sticker-tile",
              onClick: () => void doSend({ stickerId: stk.stickerId }),
              title: `\u53D1\u9001\u8868\u60C5 #${stk.tag}`
            },
            h3("img", { src: stk.assetUrl, alt: stk.tag }),
            h3("span", { style: { fontSize: 10.5 } }, stk.tag)
          )
        )
      )
    ) : null,
    h3(
      "div",
      { className: "cim-composer-tools" },
      h3(
        "div",
        { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" } },
        h3(
          "select",
          {
            className: "cim-select",
            value: mode,
            onChange: (e) => setMode(e.target.value),
            style: { padding: "3px 7px", fontSize: 11.5 }
          },
          h3("option", { value: "to_agent" }, "\u53D1\u7ED9 AI (\u8054\u52A8\u5BF9\u8BDD)"),
          props.binding ? h3("option", { value: "direct_qq" }, "\u4EBA\u5DE5\u76F4\u53D1 QQ") : null,
          h3("option", { value: "simulate_inbound" }, "\u6A21\u62DF QQ \u5165\u7AD9\u6D4B\u8BD5")
        ),
        props.binding && mode === "to_agent" ? h3(
          "label",
          { style: { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, cursor: "pointer" } },
          h3("input", {
            type: "checkbox",
            checked: deliverToQq,
            onChange: (e) => setDeliverToQq(Boolean(e.target.checked))
          }),
          "AI \u56DE\u590D\u540C\u6B65\u5230 QQ"
        ) : null
      ),
      h3(
        "div",
        { style: { display: "flex", gap: 5 } },
        h3(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => setShowStickers((v) => !v)
          },
          "\u{1F60A} \u8868\u60C5"
        ),
        h3(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => fileInputRef.current?.click()
          },
          "\u{1F5BC}\uFE0F \u53D1\u56FE"
        ),
        h3("input", {
          ref: fileInputRef,
          type: "file",
          accept: "image/*",
          style: { display: "none" },
          onChange: handleImagePick
        })
      )
    ),
    h3(
      "div",
      { className: "cim-composer-row" },
      h3("textarea", {
        className: "cim-textarea",
        rows: 2,
        placeholder: mode === "direct_qq" ? "\u4EE5\u4EBA\u5DE5\u8EAB\u4EFD\u76F4\u63A5\u53D1\u5230 QQ\uFF08\u4E0D\u5524\u9192 AI\uFF09\u2026" : mode === "simulate_inbound" ? "\u6A21\u62DF\u4E00\u6761 QQ \u6D88\u606F\u8D70\u9632\u6296\u4E0E\u95E8\u63A7\u6D41\u7A0B\u2026" : "\u76F4\u63A5\u5728\u8FD9\u91CC\u548C\u4F34\u4FA3\u804A\u5929\uFF08Enter \u53D1\u9001\uFF0CShift+Enter \u6362\u884C\uFF09\u2026",
        value: text,
        onChange: (e) => setText(e.target.value),
        onKeyDown: (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void doSend();
          }
        }
      }),
      h3(
        "button",
        {
          type: "button",
          className: "cim-btn primary",
          disabled: sending || !text.trim(),
          onClick: () => void doSend()
        },
        sending ? "\u53D1\u9001\u4E2D" : "\u53D1\u9001"
      )
    ),
    notice2 ? h3("div", { className: "cim-muted-text", style: { color: "#fbbf24" } }, notice2) : null
  );
}
function GroupTrialPanel({ sessionId, detail }) {
  const [layer, setLayer] = React3.useState("audience");
  const [view, setView] = React3.useState(null);
  const [draft, setDraft] = React3.useState({});
  const [hours, setHours] = React3.useState(1);
  const [adaptive, setAdaptive] = React3.useState(false);
  const [reserveMode, setReserveMode] = React3.useState("off");
  const [reserveCount, setReserveCount] = React3.useState("4");
  const [busy, setBusy] = React3.useState(false);
  const [message, setMessage] = React3.useState("");
  const reset = () => {
    setMessage("");
    setView((v) => v && { ...v, token: null });
  };
  const submit = async (action, target = layer) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const rule = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim() ? Number(value) : null]));
      const result = await imStore.groupTrial(sessionId, {
        action,
        layer: target,
        rule,
        hours,
        adaptive,
        token: view?.token,
        revision: action === "schedule" ? view?.reserveRevision : view?.revision,
        reserve: action === "schedule" ? { mode: reserveMode, count: Number(reserveCount) } : void 0
      });
      setView(result);
      if (action !== "preview") {
        setAdaptive(false);
        setReserveMode(result.effective.reserve?.mode ?? "off");
        setReserveCount(String(result.effective.reserve?.count ?? 4));
        setDraft(Object.fromEntries(["threshold", "daily", "interval"].map((k) => [k, String(result.effective[k])])));
      }
      if (action === "apply") setMessage("\u5DF2\u751F\u6548\uFF0C\u5230\u671F\u81EA\u52A8\u6062\u590D\u7EE7\u627F\u3002");
      if (action === "rollback") setMessage("\u5DF2\u64A4\u9500\uFF0C\u5F53\u524D\u89C4\u5219\u5DF2\u5237\u65B0\u3002");
      if (action === "schedule") setMessage("\u5DF2\u4FDD\u5B58\u672C\u7FA4\u7684\u665A\u95F4\u9884\u7559\u8BBE\u7F6E\u3002");
    } catch (err) {
      reset();
      setMessage(err instanceof Error ? err.message : "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0");
    } finally {
      setBusy(false);
    }
  };
  const button3 = (label2, action, primary = false) => h3("button", {
    type: "button",
    className: "cim-btn sm" + (primary ? " primary" : ""),
    disabled: busy,
    onClick: () => void submit(action)
  }, label2);
  const sources = {
    global: "\u5168\u5C40",
    audience: "\u672C\u7FA4\u8BD5\u9A8C",
    session: "\u4F1A\u8BDD\u8BD5\u9A8C",
    config_role: "\u89D2\u8272",
    config_field: "\u573A\u57DF",
    config_audience: "\u7FA4\u804A",
    config_session: "\u4F1A\u8BDD",
    config_installation: "\u5B89\u88C5\u914D\u7F6E"
  };
  return h3(
    "div",
    { className: "cim-card", style: { display: "grid", gap: 9, fontSize: 12, lineHeight: 1.6 } },
    h3("div", { className: "cim-card-title" }, "\u7FA4\u804A\u63D2\u8BDD\u89C4\u5219", button3(view ? "\u5237\u65B0" : "\u67E5\u770B\u4E0E\u8BD5\u8C03", "inspect")),
    message && h3("div", { role: "status" }, message),
    view && h3(
      React3.Fragment,
      null,
      h3(
        "div",
        null,
        "\u751F\u6548\u6765\u6E90 \xB7 " + (sources[view.source] ?? view.source),
        h3("div", null, `\u9608\u503C ${view.effective.threshold}\u3000\u5DF2\u7528 ${view.used}/${view.effective.daily} \u6B21\u3000\u95F4\u9694 ${view.effective.interval} \u79D2`)
      ),
      view.admissions && h3(GroupAudit, { key: layer, audit: view.admissions, detail }),
      !!view.legacyAccepted && h3("div", { className: "cim-muted-text" }, "\u6700\u8FD1\u8BC4\u5206\u4E2D\u6709 " + view.legacyAccepted + " \u6761\u4EC5\u6709\u65E7\u7248\u751F\u6210\u8BB0\u5F55\uFF0C\u672A\u8BA1\u5165\u653E\u884C\u660E\u7EC6\u3002"),
      !!view.locked && h3("div", { className: "cim-muted-text" }, "\u6709 " + view.locked + " \u6761\u660E\u786E\u5426\u51B3\uFF0C\u4E0D\u53D7\u9608\u503C\u8BD5\u8C03\u5F71\u54CD\u3002"),
      layer === "audience" && view.window && h3(
        "fieldset",
        { disabled: busy, style: { display: "grid", gap: 6, minWidth: 0 } },
        h3("legend", null, "\u672C\u7FA4\u665A\u95F4\u9884\u7559 \xB7 \u6301\u7EED\u751F\u6548"),
        h3("div", null, "\u5317\u4EAC\u65F6\u95F4 08 \u70B9\u91CD\u7F6E\uFF0C20 \u70B9\u91CA\u653E\u9884\u7559\u3002\u603B\u989D\u4E0D\u53D8\uFF0C\u76F4\u63A5\u56DE\u590D\u4E0D\u5360\u7528\u3002\u4EC5\u89C2\u5BDF\u65F6\u7167\u5E38\u53D1\u8A00\u3002"),
        h3(
          "select",
          {
            className: "cim-select",
            value: reserveMode,
            "aria-label": "\u665A\u95F4\u9884\u7559\u6A21\u5F0F",
            onChange: (e) => {
              reset();
              setReserveMode(e.target.value);
            }
          },
          h3("option", { value: "off" }, "\u5173\u95ED"),
          h3("option", { value: "observe" }, "\u4EC5\u89C2\u5BDF"),
          h3("option", { value: "enforce" }, "\u542F\u7528\u5206\u65F6\u989D\u5EA6")
        ),
        reserveMode !== "off" && h3(
          "label",
          null,
          "\u9884\u7559\u6B21\u6570",
          h3("input", {
            className: "cim-input",
            type: "number",
            min: 1,
            max: 199,
            step: 1,
            value: reserveCount,
            onChange: (e) => {
              reset();
              setReserveCount(e.target.value);
            }
          })
        ),
        h3(
          "div",
          { className: "cim-muted-text" },
          `\u5F53\u524D\u53EF\u7528 ${view.window.available} \u6B21\u3002\u8FD1 100 \u6761\u8DF3\u8FC7\u4E2D\uFF0C\u9884\u7559\u62E6\u622A ${view.skips.reserved} \u6B21\uFF0C\u989D\u5EA6\u62BD\u67E5 ${view.sampled} \u6B21\uFF0C\u672C\u5730\u89C4\u5219\u8FBE\u5230\u56DE\u590D\u7EBF ${view.above} \u6B21\u3002`
        ),
        view.evening && h3("div", { className: "cim-muted-text" }, view.evening.sampled ? `\u8FD1 7 \u5929 20\u201324 \u70B9\uFF0C\u6EE1\u8DB3\u5176\u4ED6\u6761\u4EF6\u4F46\u989D\u5EA6\u7528\u5C3D\u7684 ${view.evening.sampled} \u6761\u6D88\u606F\u4E2D\uFF0C\u672C\u5730\u89C4\u5219\u6709 ${view.evening.above} \u6761\u8FBE\u5230\u56DE\u590D\u7EBF\u3002` : "\u8FD1 7 \u5929\u6CA1\u6709\u665A\u95F4\u8865\u8BC4\u6837\u672C\u3002\u4EC5\u89C2\u5BDF\u6216\u542F\u7528\u540E\uFF0C20\u201324 \u70B9\u989D\u5EA6\u7528\u5C3D\u65F6\u4F1A\u5728\u672C\u5730\u8865\u8BC4\u3002"),
        button3("\u4FDD\u5B58\u672C\u7FA4\u9884\u7559\u8BBE\u7F6E", "schedule")
      ),
      view.quotes && h3(
        "div",
        { className: "cim-muted-text" },
        `\u542B\u70B9\u540D\u56DE\u590D\u5728\u5185\uFF0C\u8FD1 ${view.quotes.delivered} \u6B21\u5B8C\u6574\u6295\u9001\uFF0C\u539F\u53D1\u8A00\u8005\u5F15\u7528\u786E\u8BA4 ${view.quotes.confirmed} \u6B21\uFF0C\u7EA0\u6B63 ${view.quotes.corrected} \u6B21\u3002`
      ),
      view.failures && h3(
        "details",
        null,
        h3("summary", null, `\u8FD1 ${view.scoredAccepted + view.scoredSkipped} \u6B21\u63D2\u8BDD\u8BC4\u5206\u4E2D\uFF0CHTTP \u5206\u7C7B\u5668\u56DE\u9000 ${Object.values(view.failures).reduce((n, v) => n + v, 0)} \u6B21`),
        h3(
          "div",
          { className: "cim-muted-text" },
          `\u914D\u7F6E ${view.failures.configuration}\u3000\u8D85\u65F6 ${view.failures.timeout}\u3000\u7F51\u7EDC ${view.failures.network}\u3000HTTP \u72B6\u6001 ${view.failures.http}\u3000\u54CD\u5E94\u683C\u5F0F ${view.failures.invalid_json}\u3000\u7F3A\u5C11\u5206\u6570 ${view.failures.missing_score}`
        )
      ),
      h3(
        "select",
        {
          className: "cim-select",
          value: layer,
          disabled: busy,
          "aria-label": "\u8BD5\u9A8C\u8303\u56F4",
          onChange: (e) => {
            setLayer(e.target.value);
            setView(null);
            void submit("inspect", e.target.value);
          }
        },
        h3("option", { value: "audience" }, "\u6574\u4E2A\u7FA4\u804A"),
        h3("option", { value: "session" }, "\u4EC5\u6B64\u4F1A\u8BDD")
      ),
      h3(
        "div",
        { className: "cim-muted-text" },
        `Core \u6700\u8FD1 100 \u6B21\u8DF3\u8FC7\u4E2D\uFF0C\u51B3\u7B56 ${view.skips.decision}\uFF0C\u989D\u5EA6 ${view.skips.daily}\uFF0C\u95F4\u9694 ${view.skips.interval}\uFF0C\u5176\u4ED6 ${view.skips.other}\u3002\u6BCF\u65E5\u989D\u5EA6\u6309\u7FA4\u5171\u4EAB\uFF0CUTC \u96F6\u70B9\u91CD\u7F6E\u3002`
      ),
      view.suggested > 0 && h3("div", null, view.adjustment > 0 ? "\u8D1F\u53CD\u9988\u8F83\u591A\uFF0C\u5DF2\u4E34\u65F6\u63D0\u9AD8\u9608\u503C 0.05\u3002" : "\u8D1F\u53CD\u9988\u8F83\u591A\uFF0C\u5EFA\u8BAE\u8BD5\u7740\u5C06\u9608\u503C\u63D0\u9AD8 0.05\u3002"),
      view.until ? h3(
        React3.Fragment,
        null,
        h3("div", null, "\u8BD5\u9A8C\u5230\u671F\u65F6\u95F4 " + new Date(view.until).toLocaleString()),
        view.shadowed && h3("div", null, "\u6B64\u4F1A\u8BDD\u7684\u89C4\u5219\u4F18\u5148\u4E8E\u7FA4\u804A\u8BD5\u9A8C\u3002"),
        button3("\u64A4\u9500\u672C\u5C42\u8BD5\u9A8C", "rollback")
      ) : view.shadowed ? h3("div", null, "\u5F53\u524D\u4F1A\u8BDD\u5DF2\u6709\u4F18\u5148\u8BD5\u9A8C\uFF0C\u8BF7\u5207\u5230\u300C\u4EC5\u6B64\u4F1A\u8BDD\u300D\u67E5\u770B\u3002") : h3(
        React3.Fragment,
        null,
        ...[["threshold", "\u63D2\u8BDD\u9608\u503C", 0, 1, 0.05], ["daily", "\u6BCF\u65E5\u4E0A\u9650", 1, 200, 1], ["interval", "\u6700\u77ED\u95F4\u9694\uFF08\u79D2\uFF09", 1, 3600, 1]].map(([key, label2, min, max, step]) => h3(
          "label",
          { key, style: { display: "grid", gridTemplateColumns: "1fr 86px", alignItems: "center" } },
          label2,
          h3("input", {
            type: "number",
            className: "cim-input",
            min,
            max,
            step,
            disabled: busy,
            value: draft[String(key)] ?? "",
            onChange: (e) => {
              reset();
              setDraft({ ...draft, [String(key)]: e.target.value });
            }
          })
        )),
        h3(
          "select",
          {
            className: "cim-select",
            value: hours,
            disabled: busy,
            "aria-label": "\u8BD5\u9A8C\u65F6\u957F",
            onChange: (e) => {
              reset();
              setHours(Number(e.target.value));
            }
          },
          ...[1, 6, 24].map((n) => h3("option", { key: n, value: n }, n + " \u5C0F\u65F6\u540E\u6062\u590D"))
        ),
        view.autoAvailable && h3("label", null, h3("input", {
          type: "checkbox",
          checked: adaptive,
          disabled: busy,
          onChange: (e) => {
            reset();
            setAdaptive(e.target.checked);
          }
        }), "\u8D1F\u53CD\u9988\u8F83\u591A\u65F6\u5141\u8BB8\u9608\u503C\u4E0A\u8C03\u6700\u591A 0.05"),
        view.token ? h3(
          React3.Fragment,
          null,
          h3(
            "div",
            { role: "status" },
            `${layer === "session" ? "\u6B64\u4F1A\u8BDD" : "\u672C\u7FA4"}\u8BD5\u7528 ${hours} \u5C0F\u65F6\u3002\u5F53\u524D\u53EF\u7528\u989D\u5EA6 ${view.remaining} \u6B21\u3002\u8FD1 ${view.scored} \u6B21\u6709\u8BC4\u5206\u7684\u51B3\u65AD\u4E2D\uFF0C${view.crossed} \u6B21\u4F1A\u8DE8\u8FC7\u65B0\u9608\u503C\u3002${view.scoredAccepted == null ? "" : "\u5176\u4E2D\u653E\u884C " + view.scoredAccepted + " \u6B21\uFF0C\u8DF3\u8FC7 " + view.scoredSkipped + " \u6B21\u3002"}\u5B9E\u9645\u53D1\u9001\u4ECD\u53D7\u5176\u4ED6\u89C4\u5219\u9650\u5236\u3002`
          ),
          button3("\u786E\u8BA4\u9650\u65F6\u8BD5\u7528", "apply", true)
        ) : button3("\u9884\u89C8\u5F71\u54CD", "preview")
      )
    )
  );
}
function PsycheStatusCard(props) {
  const snap = props.detail?.companionSnapshot;
  const [outboxText, setOutboxText] = React3.useState("");
  const [busy, setBusy] = React3.useState(false);
  if (!props.detail?.bridgeConnected || !snap) {
    return h3(
      "div",
      { className: "cim-card" },
      h3("div", { className: "cim-card-title" }, "psyche-core \u72B6\u6001", h3("span", { className: "cim-tag warn" }, "\u5F85\u8FDE\u63A5")),
      h3(
        "div",
        { className: "cim-muted-text" },
        "\u672A\u68C0\u6D4B\u5230\u8FD0\u884C\u4E2D\u7684 dsh-companion-lab \u6865\u63A5\u670D\u52A1\u3002\u542F\u7528 dsh-companion-lab \u540E\u5C06\u81EA\u52A8\u5B9E\u65F6\u540C\u6B65\u60C5\u7EEA\u3001\u7CBE\u529B\u3001\u5173\u7CFB\u9501\u4E0E\u4E3B\u52A8 Outbox\u3002"
      )
    );
  }
  const life = snap.lifeState ?? {};
  const rel = snap.relationshipLock ?? {};
  const pendingOutbox = Array.isArray(snap.pendingOutbox) ? snap.pendingOutbox : [];
  const lastCue = snap.lastTurnCue;
  const energyPct = Math.max(0, Math.min(100, Math.round(Number(life.energy ?? 0))));
  const handleSendOutbox = async () => {
    if (!outboxText.trim() || busy) return;
    setBusy(true);
    try {
      await imStore.enqueueOutbox({ sessionId: props.sessionId, text: outboxText.trim(), flushNow: true });
      setOutboxText("");
    } finally {
      setBusy(false);
    }
  };
  return h3(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: 10 } },
    props.detail.binding?.conversationType === "group" && h3(GroupTrialPanel, { key: JSON.stringify([props.sessionId, props.detail.binding.bindingKey]), sessionId: props.sessionId, detail: props.detail }),
    h3(
      "div",
      { className: "cim-card" },
      h3(
        "div",
        { className: "cim-card-title" },
        h3("span", null, `\u751F\u547D\u6001 \xB7 ${snap.roleName ?? snap.roleId}`),
        h3(
          "span",
          { className: life.sleepState === "awake" ? "cim-tag ok" : "cim-tag purple" },
          life.sleepState === "awake" ? "\u6E05\u9192" : life.sleepState === "sleeping" ? "\u7761\u7720\u4E2D" : "\u6D45\u9192"
        )
      ),
      h3(
        "div",
        { style: { display: "flex", justifyContent: "space-between", fontSize: 12 } },
        h3("span", null, `\u5FC3\u60C5\uFF1A${life.moodDesc ?? "\u5E73\u9759"}`),
        h3("span", null, `\u7CBE\u529B ${energyPct}%`)
      ),
      h3("div", { className: "cim-meter" }, h3("div", { className: "cim-meter-fill", style: { width: `${energyPct}%` } })),
      h3(
        "div",
        { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 11.5 } },
        h3("span", { className: "cim-muted-text" }, `\u559C ${Number(life.joy ?? 0).toFixed(2)} / \u6012 ${Number(life.anger ?? 0).toFixed(2)}`),
        h3("span", { className: "cim-muted-text" }, `\u54C0 ${Number(life.sorrow ?? 0).toFixed(2)} / \u60E7 ${Number(life.fear ?? 0).toFixed(2)}`),
        h3("span", { className: "cim-muted-text" }, `\u5173\u7CFB\uFF1A${rel.roleRelation ?? "\u672A\u9501\u5B9A"}`),
        h3("span", { className: "cim-muted-text" }, `\u79F0\u547C\uFF1A${rel.preferredAddress ?? "\u9ED8\u8BA4"}`)
      ),
      lastCue ? h3(
        "div",
        { style: { display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" } },
        h3("span", { className: "cim-muted-text" }, `\u4E0A\u8F6E\u8BB0\u5FC6 Cue (#${lastCue.turnNo}):`),
        lastCue.cueHandles?.length ? lastCue.cueHandles.slice(0, 4).map(
          (ch, i) => h3("span", { key: i, className: "cim-tag info" }, ch)
        ) : h3("span", { className: "cim-tag" }, lastCue.l3Emitted ? "\u5DF2\u6CE8\u5165 L3" : "\u65E0\u989D\u5916\u6CE8\u5165")
      ) : null
    ),
    h3(
      "div",
      { className: "cim-card" },
      h3(
        "div",
        { className: "cim-card-title" },
        h3("span", null, `\u4E3B\u52A8\u642D\u8BDD Outbox (${pendingOutbox.length})`),
        h3(
          "button",
          { type: "button", className: "cim-btn sm", onClick: () => void imStore.flushOutbox(props.sessionId) },
          "\u5C1D\u8BD5\u53D1\u9001\u5230\u671F\u6D88\u606F"
        )
      ),
      pendingOutbox.length > 0 ? pendingOutbox.map(
        (item) => h3(
          "div",
          {
            key: item.messageId,
            style: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              padding: "6px 8px",
              borderRadius: 6,
              background: "rgba(168, 85, 247, 0.08)"
            }
          },
          h3("span", { style: { flex: 1, overflow: "hidden", textOverflow: "ellipsis" } }, item.text),
          h3(
            "button",
            {
              type: "button",
              className: "cim-btn sm danger",
              onClick: () => void imStore.withdrawOutbox(item.messageId, props.sessionId)
            },
            "\u64A4\u56DE"
          )
        )
      ) : h3("div", { className: "cim-muted-text" }, "\u6682\u65E0\u5F85\u6295\u9012\u7684\u4E3B\u52A8\u642D\u8BDD\u6D88\u606F\u3002"),
      h3(
        "div",
        { style: { display: "flex", gap: 6 } },
        h3("input", {
          className: "cim-input",
          style: { flex: 1 },
          placeholder: "\u6D4B\u8BD5\u7ACB\u5373\u5165\u961F\u5E76\u6295\u9012\u4E00\u6761\u4E3B\u52A8\u642D\u8BDD\u2026",
          value: outboxText,
          onChange: (e) => setOutboxText(e.target.value)
        }),
        h3(
          "button",
          {
            type: "button",
            className: "cim-btn sm primary",
            disabled: busy || !outboxText.trim(),
            onClick: () => void handleSendOutbox()
          },
          "\u89E6\u53D1"
        )
      )
    )
  );
}
function QrAndBotPanel(props) {
  const [name2, setName] = React3.useState("QQ \u5B98\u65B9\u4F34\u4FA3\u673A\u5668\u4EBA");
  const [appId, setAppId] = React3.useState("");
  const [appSecret, setAppSecret] = React3.useState("");
  const [ownerOpenid, setOwnerOpenid] = React3.useState("");
  const [groupPolicy, setGroupPolicy] = React3.useState("allow_interject");
  const [busy, setBusy] = React3.useState(false);
  const [msg, setMsg] = React3.useState(null);
  const handleSaveManual = async () => {
    if (!appId.trim() || !appSecret.trim()) {
      setMsg("\u8BF7\u586B\u5199 QQ \u5B98\u65B9\u673A\u5668\u4EBA AppID \u548C AppSecret");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await imStore.saveBot({
        name: name2,
        platform: "qq_official",
        appId: appId.trim(),
        appSecret: appSecret.trim(),
        ownerOpenid: ownerOpenid.trim(),
        groupPolicy,
        enabled: true
      });
      if (res.ok) {
        setAppId("");
        setAppSecret("");
        setMsg("\u673A\u5668\u4EBA\u51ED\u8BC1\u5DF2\u4FDD\u5B58\u5230\u670D\u52A1\u5668\u7684 state.json\u3002\u8BF7\u9650\u5236\u6587\u4EF6\u8BBF\u95EE\u6743\u9650\uFF0C\u7136\u540E\u70B9\u51FB\u300C\u542F\u52A8\u8FDE\u63A5\u300D\u3002");
      } else {
        setMsg(res.error ?? "\u4FDD\u5B58\u5931\u8D25");
      }
    } finally {
      setBusy(false);
    }
  };
  const qr = props.qrSession;
  return h3(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: 16 } },
    h3(
      "div",
      { className: "cim-card" },
      h3(
        "div",
        { className: "cim-card-title" },
        h3("span", null, "\u65B9\u5F0F\u4E00\uFF1A\u624B\u673A QQ \u626B\u7801\u4E00\u952E\u521B\u5EFA\u5E76\u63A5\u5165\u817E\u8BAF\u5B98\u65B9\u673A\u5668\u4EBA\uFF08\u63A8\u8350\uFF09"),
        h3("span", { className: "cim-tag ok" }, "\u514D\u516C\u7F51 IP \xB7 WebSocket")
      ),
      h3(
        "div",
        { className: "cim-muted-text" },
        "\u4F7F\u7528\u5B98\u65B9 @tencent-connect/qqbot-connector \u534F\u8BAE\uFF1A\u624B\u673A QQ \u626B\u7801\u786E\u8BA4\u540E\u81EA\u52A8\u83B7\u53D6 AppID \u4E0E AppSecret\uFF0C\u76F4\u63A5\u542F\u52A8\u5B98\u65B9 WebSocket \u957F\u8FDE\u63A5\uFF0C\u65E0\u9700\u57DF\u540D\u3001\u65E0\u9700 HTTPS \u8BC1\u4E66\u3002"
      ),
      h3(
        "div",
        { className: "cim-qr-box" },
        qr && qr.qrDataUrl && (qr.status === "waiting_scan" || qr.status === "scanned") ? h3("img", { src: qr.qrDataUrl, alt: "\u624B\u673A QQ \u626B\u7801\u63A5\u5165\u673A\u5668\u4EBA" }) : null,
        h3(
          "div",
          { style: { fontSize: 12.5, fontWeight: 500 } },
          !qr ? "\u70B9\u51FB\u4E0B\u65B9\u6309\u94AE\u751F\u6210\u4E13\u5C5E\u7ED1\u5B9A\u4E8C\u7EF4\u7801" : qr.status === "starting" ? "\u6B63\u5728\u5411\u817E\u8BAF\u5F00\u653E\u5E73\u53F0\u7533\u8BF7\u4E8C\u7EF4\u7801\u2026" : qr.status === "waiting_scan" ? "\u8BF7\u7528\u624B\u673A QQ \u626B\u63CF\u4E0A\u65B9\u4E8C\u7EF4\u7801\u5B8C\u6210\u521B\u5EFA/\u6388\u6743" : qr.status === "scanned" ? "\u5DF2\u626B\u7801\uFF0C\u8BF7\u5728\u624B\u673A QQ \u4E0A\u70B9\u51FB\u786E\u8BA4\u2026" : qr.status === "success" ? `\u63A5\u5165\u6210\u529F\uFF01AppID: ${qr.appId ?? ""}\uFF0C\u5DF2\u81EA\u52A8\u542F\u52A8\u8FDE\u63A5` : qr.status === "cancelled" ? "\u5DF2\u53D6\u6D88\u626B\u7801" : `\u626B\u7801\u5931\u8D25\uFF1A${qr.error ?? "\u8BF7\u91CD\u8BD5"}`
        ),
        h3(
          "div",
          { style: { display: "flex", gap: 8 } },
          h3(
            "button",
            {
              type: "button",
              className: "cim-btn primary",
              onClick: () => void imStore.startQrLogin()
            },
            qr && qr.status === "waiting_scan" ? "\u5237\u65B0\u4E8C\u7EF4\u7801" : "\u751F\u6210\u624B\u673A QQ \u626B\u7801\u4E8C\u7EF4\u7801"
          ),
          qr && (qr.status === "starting" || qr.status === "waiting_scan" || qr.status === "scanned") ? h3(
            "button",
            { type: "button", className: "cim-btn", onClick: () => void imStore.cancelQrLogin() },
            "\u53D6\u6D88"
          ) : null
        )
      )
    ),
    h3(
      "div",
      { className: "cim-card" },
      h3("div", { className: "cim-card-title" }, "\u65B9\u5F0F\u4E8C\uFF1A\u624B\u52A8\u586B\u5199 QQ \u5F00\u653E\u5E73\u53F0 AppID / AppSecret"),
      h3(
        "div",
        { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 } },
        h3("input", { className: "cim-input", placeholder: "\u673A\u5668\u4EBA\u540D\u79F0", value: name2, onChange: (e) => setName(e.target.value) }),
        h3("input", { className: "cim-input", placeholder: "AppID (\u5982 102xxxxxx)", value: appId, onChange: (e) => setAppId(e.target.value) }),
        h3("input", { className: "cim-input", type: "password", placeholder: "AppSecret\uFF08\u5728 DSH \u670D\u52A1\u5668\u4E0A\u660E\u6587\u4FDD\u5B58\uFF09", value: appSecret, onChange: (e) => setAppSecret(e.target.value) }),
        h3("input", { className: "cim-input", placeholder: "\u4E3B\u4EBA OpenID\uFF08\u4EC5\u586B\u5199\u53EF\u4FE1\u7528\u6237\uFF09", value: ownerOpenid, onChange: (e) => setOwnerOpenid(e.target.value) }),
        ownerOpenid.trim() === "*" ? h3("div", { className: "cim-tag warn" }, "\u8B66\u544A\uFF1A* \u4F1A\u5411\u6240\u6709\u79C1\u804A\u7528\u6237\u5F00\u653E\u7EC8\u7AEF\u548C\u6587\u4EF6\u5DE5\u5177\u3002") : null
      ),
      h3(
        "div",
        { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" } },
        h3(
          "select",
          { className: "cim-select", value: groupPolicy, onChange: (e) => setGroupPolicy(e.target.value) },
          h3("option", { value: "allow_interject" }, "\u7FA4\u804A\u7B56\u7565\uFF1A\u5141\u8BB8\u975E @ \u9759\u9ED8\u65C1\u542C + psyche-core \u610F\u613F\u63D2\u8BDD"),
          h3("option", { value: "mention_only" }, "\u7FA4\u804A\u7B56\u7565\uFF1A\u4EC5\u54CD\u5E94 @\u673A\u5668\u4EBA \u6D88\u606F")
        ),
        h3(
          "button",
          { type: "button", className: "cim-btn primary", disabled: busy, onClick: () => void handleSaveManual() },
          "\u4FDD\u5B58\u673A\u5668\u4EBA\u914D\u7F6E"
        )
      ),
      msg ? h3("div", { className: "cim-muted-text", style: { color: "#38bdf8" } }, msg) : null
    ),
    h3(
      "div",
      { className: "cim-card" },
      h3("div", { className: "cim-card-title" }, `\u5DF2\u914D\u7F6E\u673A\u5668\u4EBA (${props.bots.length})`),
      props.bots.length === 0 ? h3("div", { className: "cim-muted-text" }, "\u6682\u65E0\u673A\u5668\u4EBA\uFF0C\u8BF7\u5148\u626B\u7801\u6216\u624B\u52A8\u6DFB\u52A0\u3002") : props.bots.map(
        (bot) => h3(
          "div",
          {
            key: bot.botId,
            style: {
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 8,
              border: "1px solid var(--dsw-alias-border-subtle, rgba(130,145,175,0.2))",
              flexWrap: "wrap"
            }
          },
          h3(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 3 } },
            h3(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 7, fontWeight: 600, fontSize: 13 } },
              h3("span", { className: `cim-dot ${bot.connectionState === "connected" ? "online" : bot.connectionState}` }),
              bot.name,
              h3("span", { className: "cim-tag info" }, `AppID: ${bot.appId || "\u672A\u586B"}`),
              bot.dryRun ? h3("span", { className: "cim-tag warn" }, "\u8BD5\u8FD0\u884C") : null,
              bot.nonMentionGroupObserved ? h3("span", { className: "cim-tag ok" }, "\u5DF2\u652F\u6301\u7FA4\u975E @ \u76D1\u542C") : null
            ),
            h3(
              "div",
              { className: "cim-muted-text" },
              `\u72B6\u6001\uFF1A${bot.connectionState} \xB7 \u5BC6\u94A5\uFF1A${bot.appSecretSet ? "\u5DF2\u4FDD\u5B58\u5728\u670D\u52A1\u5668" : "\u7F3A\u5931"} \xB7 \u4E3B\u52A8\u642D\u8BDD\uFF1A${bot.allowProactive ? "\u5F00" : "\u5173"}${bot.lastError ? ` \xB7 \u9519\u8BEF\uFF1A${bot.lastError}` : ""}`
            )
          ),
          h3(
            "div",
            { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            bot.connectionState === "connected" ? h3("button", { type: "button", className: "cim-btn sm", onClick: () => void imStore.stopBot(bot.botId) }, "\u65AD\u5F00") : h3("button", { type: "button", className: "cim-btn sm primary", onClick: () => void imStore.startBot(bot.botId) }, "\u542F\u52A8\u8FDE\u63A5"),
            h3(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                onClick: () => void imStore.saveBot({ botId: bot.botId, dryRun: !bot.dryRun })
              },
              bot.dryRun ? "\u9000\u51FA\u8BD5\u8FD0\u884C" : "\u5207\u6362\u8BD5\u8FD0\u884C"
            ),
            h3(
              "button",
              { type: "button", className: "cim-btn sm danger", onClick: () => void imStore.deleteBot(bot.botId) },
              "\u5220\u9664"
            )
          )
        )
      )
    )
  );
}
function AliasesAndStickersPanel(props) {
  const [extId, setExtId] = React3.useState("");
  const [nickname, setNickname] = React3.useState("");
  const [isOwner, setIsOwner] = React3.useState(false);
  const handleAddAlias = async () => {
    if (!extId.trim() || !nickname.trim()) return;
    await imStore.saveAlias({
      platform: "qq_official",
      externalId: extId.trim(),
      nickname: nickname.trim(),
      isOwner
    });
    setExtId("");
    setNickname("");
    setIsOwner(false);
  };
  return h3(
    "div",
    { className: "cim-assets-layout" },
    h3(StickerGallery, { items: props.stickers }),
    h3(
      "div",
      { className: "cim-card" },
      h3("div", { className: "cim-card-title" }, "OpenID \u6635\u79F0\u4E0E\u4E3B\u4EBA\u6620\u5C04\u5E93"),
      h3(
        "div",
        { className: "cim-muted-text" },
        "\u817E\u8BAF\u5B98\u65B9 QQ \u673A\u5668\u4EBA\u4F7F\u7528\u52A0\u5BC6 OpenID \u6807\u8BC6\u7528\u6237\u3002\u5728\u6B64\u4E3A\u5E38\u89C1 OpenID \u7ED1\u5B9A\u771F\u5B9E\u6635\u79F0\u6216\u6807\u8BB0\u4E3A\u4E3B\u4EBA\uFF08\u4E3B\u4EBA\u79C1\u804A\u81EA\u52A8\u8DEF\u7531\u81F3\u5B8C\u6574\u5DE5\u5177 Preset\uFF0C\u5176\u4F59\u5168\u90E8\u5B89\u5168\u9694\u79BB\uFF09\u3002"
      ),
      h3("input", { className: "cim-input", placeholder: "QQ OpenID", value: extId, onChange: (e) => setExtId(e.target.value) }),
      h3("input", { className: "cim-input", placeholder: "\u79F0\u547C / \u6635\u79F0", value: nickname, onChange: (e) => setNickname(e.target.value) }),
      h3(
        "div",
        { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
        h3(
          "label",
          { style: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 } },
          h3("input", { type: "checkbox", checked: isOwner, onChange: (e) => setIsOwner(Boolean(e.target.checked)) }),
          "\u6807\u8BB0\u4E3A\u4E3B\u4EBA (Owner)"
        ),
        h3("button", { type: "button", className: "cim-btn sm primary", onClick: () => void handleAddAlias() }, "\u6DFB\u52A0\u6620\u5C04")
      ),
      props.aliases.map(
        (a) => h3(
          "div",
          {
            key: a.key,
            style: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, paddingTop: 6, borderTop: "1px solid rgba(130,145,175,0.14)" }
          },
          h3("span", null, `${a.nickname} (${a.externalId.slice(0, 12)}\u2026) `, a.isOwner ? h3("span", { className: "cim-tag ok" }, "\u4E3B\u4EBA") : null),
          h3("button", { type: "button", className: "cim-btn sm danger", onClick: () => void imStore.deleteAlias(a.key) }, "\u5220\u9664")
        )
      )
    )
  );
}

// src/client/social.ts
var React4 = __toESM(require("react"), 1);
var h4 = React4.createElement;
var note = (s) => h4("div", { className: "cim-mm-help" }, s);
function SocialPanel() {
  const [groups, setGroups] = React4.useState([]);
  const [active, setActive] = React4.useState("");
  const [alias, setAlias] = React4.useState("");
  const [selected, setSelected] = React4.useState("");
  const [busy, setBusy] = React4.useState(false);
  const [message, setMessage] = React4.useState("");
  const group = groups.find((g) => g.key === active) ?? groups[0];
  const load = async (action, details = {}) => {
    setBusy(true);
    try {
      const result = await apiJson("/social", action ? { method: "PATCH", body: JSON.stringify({ key: group?.key, action, ...details }) } : {});
      if (!result.ok) return setMessage(result.error || "\u64CD\u4F5C\u5931\u8D25");
      setGroups(result.groups);
      setSelected("");
      setMessage(action ? "\u5DF2\u4FDD\u5B58" : "");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "\u8BFB\u53D6\u5931\u8D25");
    } finally {
      setBusy(false);
    }
  };
  React4.useEffect(() => {
    void load();
  }, []);
  const button3 = (label2, fn, primary = false, block = false) => h4("button", {
    type: "button",
    className: "cim-btn sm" + (primary ? " primary" : ""),
    disabled: busy || block,
    onClick: fn
  }, label2);
  return h4(
    "section",
    { className: "cim-card cim-mm-card" },
    h4("div", { className: "cim-mm-toolbar" }, h4("h3", null, "\u4ECE\u672C\u7FA4\u793A\u8303\u4E2D\u5B66\u4E60"), button3("\u5237\u65B0\u8BC1\u636E", () => void load())),
    note("\u9009\u62E9\u4E00\u4E2A\u7FA4\uFF0C\u89C2\u5BDF\u7FA4\u53CB\u5982\u4F55 @ \u5176\u4ED6\u673A\u5668\u4EBA\u3002\u9ED8\u8BA4\u5728\u672C\u5730\u63D0\u53D6\u6307\u4EE4\u6A21\u677F\u548C\u914D\u5BF9\u4FE1\u606F\u3002\u5173\u95ED\u540E\u6E05\u9664\u6B64\u7FA4\u7684\u5B66\u4E60\u8BB0\u5F55\u53CA\u6388\u6743\u3002"),
    message && h4("div", { className: "cim-mm-notice", role: "status" }, message),
    !group ? note(busy ? "\u6B63\u5728\u52A0\u8F7D\u7FA4\u5217\u8868\u2026" : "\u5C1A\u672A\u7ED1\u5B9A QQ \u7FA4\u3002\u8BF7\u5148\u63A5\u5165\u673A\u5668\u4EBA\u5E76\u5EFA\u7ACB\u7FA4\u4F1A\u8BDD\u3002") : h4(
      "div",
      { className: "cim-mm-actions" },
      h4("select", {
        className: "cim-select",
        "aria-label": "\u89C2\u5BDF\u7FA4",
        disabled: busy,
        value: group.key,
        onChange: (ev) => {
          setActive(ev.target.value);
          setSelected("");
          setMessage("");
        }
      }, groups.map((g) => h4("option", { key: g.key, value: g.key }, (g.enabled ? "\u89C2\u5BDF\u4E2D \xB7 " : "\u5173\u95ED \xB7 ") + g.title + " \xB7 " + g.key))),
      group.enabled ? button3("\u5173\u95ED\u5E76\u6E05\u9664", () => {
        if (window.confirm("\u6E05\u9664\u6B64\u7FA4\u7684\u5B66\u4E60\u8BB0\u5F55\u548C\u5168\u90E8\u8C03\u7528\u6388\u6743\uFF1F")) void load("disable");
      }) : button3("\u5F00\u542F\u672C\u7FA4\u89C2\u5BDF", () => void load("enable"), true)
    ),
    group?.enabled && h4(
      React4.Fragment,
      null,
      h4(
        "div",
        { className: "cim-mm-notice" },
        "\u4EC5\u5728\u7FA4\u53CB\u660E\u786E @ \u672C\u673A\u5668\u4EBA\u5E76\u53D1\u9001\u201C\u8C03\u7528 \u522B\u540D \u53C2\u6570\u201D\u65F6\u5C1D\u8BD5\u4E00\u6B21\u3002\u9700\u5728 DSH \u966A\u4F34\u5DE5\u5177\u6743\u9650\u4E2D\u5141\u8BB8\u7FA4\u804A\u4F7F\u7528 psyche_call_group_bot\uFF0C\u5E76\u542F\u7528 QQ Markdown\u3002"
      ),
      h4(
        "label",
        { className: "cim-mm-toggle" },
        h4("input", {
          type: "checkbox",
          checked: !!group.analyzeImages,
          disabled: busy || !group.vision && !group.analyzeImages,
          onChange: (ev) => void load("images", { enabled: ev.target.checked })
        }),
        "\u5206\u6790\u672C\u7FA4\u673A\u5668\u4EBA\u7684\u56FE\u7247\u56DE\u6267"
      ),
      note("\u5F00\u542F\u540E\uFF0C\u4EC5\u5C06\u5DF2\u914D\u5BF9\u4E14\u6587\u5B57\u4E0D\u8DB3\u7684\u673A\u5668\u4EBA\u56DE\u56FE\u53D1\u7ED9\u6240\u9009\u8BC6\u56FE\u670D\u52A1\u3002\u6BCF\u6761\u6700\u591A\u4E00\u5F20\uFF0C\u6BCF\u7FA4\u6BCF\u5929\u6700\u591A 20 \u5F20\u3002\u56FE\u7247\u4E0D\u8FDB\u8868\u60C5\u5E93\uFF0C\u8BC6\u56FE\u7ED3\u679C\u4E0D\u80FD\u6388\u4E88\u8C03\u7528\u6743\u3002"),
      !group.vision && note("\u8BF7\u5148\u5728\u300C\u591A\u6A21\u6001\u300D\u4E2D\u9009\u62E9\u8BC6\u56FE\u6A21\u578B\u3002"),
      !group.markdown && note("\u5F53\u524D\u673A\u5668\u4EBA\u672A\u542F\u7528 Markdown\uFF0C\u53EA\u80FD\u89C2\u5BDF\u3002"),
      group.lastStatus && note("\u6700\u8FD1\u4E00\u6B21\u5904\u7406 \xB7 " + group.lastStatus),
      !group.candidates.length && note("\u7B49\u5F85\u53EF\u9A8C\u8BC1\u7684\u793A\u8303\u3002\u9700\u8981\u817E\u8BAF\u63A8\u9001\u4ED6\u4EBA\u63D0\u53CA\u3001\u660E\u786E\u7684\u53D1\u9001\u8005\u8EAB\u4EFD\u53CA\u673A\u5668\u4EBA\u7684\u5173\u8054\u56DE\u590D\u3002"),
      h4("div", { className: "cim-mm-columns" }, group.candidates.map((c) => {
        const act = (action) => void load(action, { id: c.id });
        return h4(
          "section",
          { key: c.id, className: "cim-card cim-mm-card" },
          h4(
            "div",
            { className: "cim-mm-toolbar" },
            h4("h3", null, c.effect ?? (c.images ? "\u56FE\u7247\u56DE\u6267" : "\u672A\u8BC6\u522B")),
            h4("span", null, c.alias ? "\u5DF2\u6279\u51C6" : c.rejected ? "\u5DF2\u5FFD\u7565" : c.reason ? "\u89C2\u5BDF\u4E2D" : "\u5F85\u5BA1\u6838")
          ),
          h4("code", null, c.syntax),
          note("\u76EE\u6807\u6210\u5458 \xB7 " + c.target),
          note(c.total + " \u6B21\u914D\u5BF9 \xB7 " + c.speakers + " \u4F4D\u6709\u6548\u793A\u8303\u8005 \xB7 " + c.matches + " \u6B21\u5339\u914D \xB7 " + c.quotes + " \u6B21\u5339\u914D\u6709\u5F15\u7528"),
          note(c.errors + " \u6B21\u4E0D\u7B26 \xB7 \u7F6E\u4FE1\u5EA6 " + c.confidence + "%" + (c.median == null ? "" : " \xB7 \u56DE\u590D\u4E2D\u4F4D\u6570 " + c.median + " \u79D2")),
          !!c.images && note("\u56FE\u7247\u56DE\u6267 " + c.images + " \u6B21 \xB7 \u8BC6\u56FE\u5206\u7C7B " + c.classified + " \u6B21 \xB7 \u5F85\u6838\u5B9E " + c.pending + " \u6B21"),
          !!c.unverified && note(c.unverified + " \u6B21\u8EAB\u4EFD\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u4EC5\u4F5C\u89C2\u5BDF\u3002"),
          c.alias ? h4(
            "div",
            { className: "cim-mm-actions" },
            h4("code", null, "@\u672C\u673A\u5668\u4EBA \u8C03\u7528 " + c.alias + (c.suffix ? " " + c.suffix : "")),
            button3("\u64A4\u9500", () => act("revoke"))
          ) : c.rejected ? button3("\u6062\u590D\u89C2\u5BDF", () => act("restore")) : selected === c.id ? h4(
            React4.Fragment,
            null,
            note("\u8BF7\u6838\u5BF9\u76EE\u6807\u8EAB\u4EFD\u4E0E\u5B9E\u9645\u8BED\u4E49\u3002\u6279\u51C6\u540E\uFF0C\u672C\u7FA4\u6210\u5458\u53EF\u8BF7\u6C42\u5411\u76EE\u6807\u53D1\u9001\u8BE5\u53EA\u8BFB\u67E5\u8BE2\u3002"),
            h4("input", {
              className: "cim-input",
              "aria-label": "\u8C03\u7528\u522B\u540D",
              value: alias,
              placeholder: "2 \u81F3 12 \u4E2A\u6C49\u5B57\u6216\u5B57\u6BCD",
              maxLength: 12,
              onChange: (ev) => setAlias(ev.target.value)
            }),
            h4(
              "div",
              { className: "cim-mm-actions" },
              button3("\u5DF2\u6838\u5B9E\u53EA\u8BFB\uFF0C\u6279\u51C6", () => void load("approve", {
                id: c.id,
                effect: c.effect,
                updated: c.updated,
                readOnly: true,
                alias
              }), true, !alias.trim()),
              button3("\u53D6\u6D88", () => setSelected(""))
            )
          ) : h4(
            "div",
            { className: "cim-mm-actions" },
            c.reason ? note(c.reason) : button3("\u5BA1\u6838\u6307\u4EE4", () => {
              setSelected(c.id);
              setAlias(c.effect ?? "");
            }, true),
            button3("\u5FFD\u7565", () => act("reject"))
          )
        );
      }))
    )
  );
}

// src/client/search.ts
var React5 = __toESM(require("react"), 1);

// src/search-config.ts
var searchModes = ["off", "manual", "addressed", "auto"];
var searchRanges = {
  dailyLimit: [1, 2e3],
  groupLimit: [1, 1e3],
  ownerLimit: [1, 1e3],
  groupCooldown: [0, 3600],
  ownerCooldown: [0, 3600],
  perTurn: [1, 3],
  timeoutSeconds: [2, 45],
  maxAgeSeconds: [15, 300],
  resultCount: [1, 5],
  snippetChars: [0, 240],
  maxQueryChars: [8, 100]
};
var searchDefaults = () => ({
  mode: "auto",
  shortcuts: true,
  sources: "links",
  dailyLimit: 100,
  ownerLimit: 40,
  groupLimit: 25,
  ownerCooldown: 5,
  groupCooldown: 20,
  perTurn: 1,
  timeoutSeconds: 12,
  maxAgeSeconds: 90,
  resultCount: 3,
  snippetChars: 100,
  maxQueryChars: 80,
  blockedWords: [],
  allowDomains: [],
  denyDomains: []
});
function searchPolicy(cfg, binding) {
  const group = binding.conversationType === "group";
  const rule = binding.searchRule ?? {};
  const level = Math.min(searchModes.indexOf(cfg.mode), searchModes.indexOf(rule.mode ?? cfg.mode));
  return {
    mode: binding.searchEnabled ? searchModes[level] ?? "off" : "off",
    dailyLimit: Math.min(cfg.dailyLimit, rule.dailyLimit ?? (group ? cfg.groupLimit : cfg.ownerLimit)),
    cooldownSeconds: rule.cooldownSeconds ?? (group ? cfg.groupCooldown : cfg.ownerCooldown)
  };
}

// src/client/search.ts
var h5 = React5.createElement;
var modes = { auto: "\u81EA\u4E3B\u5224\u65AD", addressed: "\u4EC5\u88AB\u76F4\u63A5\u70B9\u540D", manual: "\u4EC5\u641C\u7D22\u6307\u4EE4", off: "\u5173\u95ED" };
var help = (text) => h5("div", { className: "cim-mm-help" }, text);
var field2 = (name2, control) => h5("label", { className: "cim-mm-field" }, name2, control);
var pair = (...children) => h5("div", { className: "cim-mm-pair" }, ...children);
var card = (name2, ...children) => h5("section", { className: "cim-card cim-mm-card" }, h5("h3", null, name2), ...children);
function choose(name2, value, options, set) {
  return field2(name2, h5(
    "select",
    { className: "cim-select", value, onChange: (e) => set(e.target.value) },
    Object.entries(options).map(([key, text]) => h5("option", { value: key, key }, text))
  ));
}
function number(name2, value, range, set, inherit) {
  return field2(name2, h5("input", {
    className: "cim-input",
    type: "number",
    min: range[0],
    max: range[1],
    step: 1,
    required: inherit === void 0,
    value: Number.isFinite(value) ? value : "",
    placeholder: inherit === void 0 ? "" : "\u7EE7\u627F " + inherit,
    onChange: (e) => set(e.target.value === "" ? void 0 : Number(e.target.value))
  }));
}
function SearchPanel({ dryRun }) {
  const [state, setState] = React5.useState();
  const [busy, setBusy] = React5.useState(false);
  const [dirty, setDirty] = React5.useState(false);
  const [notice2, setNotice] = React5.useState("");
  async function sync(save2) {
    setBusy(true);
    try {
      const body = state && {
        config: state.config,
        revision: state.revision,
        bindings: state.rows.map(({ bindingKey, sessionId, enabled, rule }) => ({ bindingKey, sessionId, enabled, rule }))
      };
      const result = await apiJson("/search", save2 ? { method: "PATCH", body: JSON.stringify(body) } : {});
      if (!result.ok) return setNotice(result.error || "\u641C\u7D22\u8BBE\u7F6E\u8BFB\u53D6\u5931\u8D25\u3002");
      setState(result);
      setDirty(false);
      setNotice(save2 ? "\u5DF2\u4FDD\u5B58\uFF0C\u4E0B\u4E00\u6761\u6D88\u606F\u8D77\u751F\u6548\u3002" : "");
    } catch {
      setNotice("\u65E0\u6CD5\u8FDE\u63A5 IM \u670D\u52A1\uFF0C\u8BF7\u91CD\u8BD5\u3002");
    } finally {
      setBusy(false);
    }
  }
  React5.useEffect(() => {
    void sync(false);
  }, []);
  if (!state) return h5(
    "div",
    { className: "cim-card" },
    notice2 || "\u6B63\u5728\u8BFB\u53D6\u641C\u7D22\u8BBE\u7F6E\u2026",
    notice2 && h5("button", { className: "cim-btn", onClick: () => void sync(false) }, "\u91CD\u8BD5")
  );
  const { config: c, rows, usage: u } = state;
  const patch = (changes) => {
    setState({ ...state, config: { ...c, ...changes } });
    setDirty(true);
  };
  const setRoom = (row, values) => {
    setState({ ...state, rows: rows.map((r) => r === row ? { ...r, ...values } : r) });
    setDirty(true);
  };
  const n = (key, name2) => number(name2, c[key], searchRanges[key], (v) => patch({ [key]: v ?? NaN }));
  const words = (key, name2) => field2(name2, h5("textarea", {
    className: "cim-textarea",
    rows: 2,
    value: c[key].join("\n"),
    spellCheck: false,
    onChange: (e) => patch({ [key]: e.target.value.split("\n") })
  }));
  const status2 = (v) => v === null ? "\u5F85\u4F1A\u8BDD\u8FDE\u63A5\u6838\u9A8C" : v ? "\u5DF2\u6388\u6743" : "\u672A\u6388\u6743";
  const save = (e) => {
    e.preventDefault();
    if (!busy && dirty) void sync(true);
  };
  return h5(
    "form",
    { className: "cim-mm cim-search", onSubmit: save },
    h5(
      "div",
      { className: "cim-mm-toolbar" },
      h5("div", null, h5("strong", null, "\u8054\u7F51\u641C\u7D22"), help("\u7531 DSH \u9009\u62E9\u641C\u7D22\u670D\u52A1\u548C\u8BA1\u8D39\u8D26\u53F7\uFF0C\u4F7F\u7528\u524D\u8BF7\u6838\u5BF9\u63D0\u4F9B\u65B9\u3002")),
      h5(
        "div",
        { className: "cim-mm-actions" },
        h5("button", { type: "button", className: "cim-btn", disabled: busy, onClick: () => void sync(false) }, dirty ? "\u653E\u5F03\u4FEE\u6539" : "\u5237\u65B0\u7528\u91CF"),
        h5("button", { type: "submit", className: "cim-btn primary", disabled: busy || !dirty }, busy ? "\u5904\u7406\u4E2D\u2026" : "\u4FDD\u5B58\u641C\u7D22\u8BBE\u7F6E")
      )
    ),
    c.mode === "manual" && !c.shortcuts && help("\u5F53\u524D\u4EC5\u5141\u8BB8\u6307\u4EE4\u4E14\u5DF2\u7981\u7528\u5FEB\u6377\u6307\u4EE4\uFF0C\u6240\u6709\u4F1A\u8BDD\u90FD\u5C06\u6682\u505C\u641C\u7D22\u3002"),
    notice2 && h5("div", { className: "cim-mm-notice", role: "status" }, notice2),
    (!state.web || dryRun) && h5("div", { className: "cim-mm-notice" }, dryRun ? "\u8BD5\u8FD0\u884C\u4E2D\uFF0C\u641C\u7D22\u6682\u505C\u3002" : "DSH Web \u670D\u52A1\u672A\u52A0\u8F7D\uFF0C\u641C\u7D22\u4E0D\u53EF\u7528\u3002"),
    h5(
      "div",
      { className: "cim-search-meter" },
      h5(
        "div",
        { className: "cim-mm-toolbar" },
        h5("strong", null, "\u4ECA\u65E5\u8BF7\u6C42 \xB7 " + u.day),
        h5("span", null, u.used + " / " + (Number.isFinite(c.dailyLimit) ? c.dailyLimit : "\u2014") + " \u6B21")
      ),
      h5("progress", { value: u.used, max: c.dailyLimit || 1, "aria-label": "\u4ECA\u65E5\u641C\u7D22\u7528\u91CF" }),
      help("\u81EA\u4E3B " + u.auto + " \xB7 \u6709\u7ED3\u679C " + u.found + " \xB7 \u65E0\u53EF\u7528\u6765\u6E90 " + u.empty + " \xB7 \u5931\u8D25 " + u.failed + " \xB7 \u53D6\u6D88 " + u.cancelled + "\u3002\u6309\u5C1D\u8BD5\u8BA1\u6570\uFF0C\u5317\u4EAC\u65F6\u95F4\u96F6\u70B9\u91CD\u7F6E\u3002\u670D\u52A1\u5546\u8D26\u5355\u53EF\u80FD\u4E0D\u540C\u3002")
    ),
    h5(
      "fieldset",
      { className: "cim-mm-columns", disabled: busy },
      h5(
        "div",
        { className: "cim-mm" },
        card(
          "\u53C2\u4E0E\u6761\u4EF6",
          choose("\u5168\u5C40\u6A21\u5F0F", c.mode, modes, (v) => patch({ mode: v })),
          help("\u81EA\u4E3B\u5224\u65AD\u5141\u8BB8\u666E\u8D5B\u73C2\u5728 Core \u5DF2\u51B3\u5B9A\u53C2\u4E0E\u7684\u5BF9\u8BDD\u91CC\u81EA\u884C\u67E5\u8BC1\uFF0C\u4E0D\u8981\u6C42 @\u3002\u70B9\u540D\u6A21\u5F0F\u4EC5\u5728\u7FA4\u91CC\u5355\u72EC @ \u65F6\u81EA\u4E3B\u67E5\u8BE2\uFF0C\u4E3B\u4EBA\u79C1\u804A\u4E0D\u53D7\u6B64\u9650\u5236\u3002"),
          h5("label", { className: "cim-mm-toggle" }, h5("input", {
            type: "checkbox",
            checked: c.shortcuts,
            onChange: (e) => patch({ shortcuts: e.target.checked })
          }), "\u540C\u65F6\u4FDD\u7559\u201C\u641C\u7D22 \u2026\u201D\u548C /search \u5FEB\u6377\u6307\u4EE4"),
          help("\u81EA\u4E3B\u67E5\u8BE2\u9700\u5728 DSH \u966A\u4F34\u5DE5\u5177\u6743\u9650\u4E2D\u5141\u8BB8 psyche_search_auto\u3002\u5FEB\u6377\u6307\u4EE4\u5355\u72EC\u9700\u8981 psyche_search_public\u3002\u65B0\u7ED1\u5B9A\u9ED8\u8BA4\u5173\u95ED\u3002"),
          pair(n("perTurn", "\u6BCF\u8F6E\u6700\u591A\u67E5\u8BE2\u6B21\u6570"), n("maxAgeSeconds", "\u672C\u8F6E\u6388\u6743\u6709\u6548\u671F\uFF08\u79D2\uFF09")),
          pair(n("timeoutSeconds", "\u5355\u6B21\u8D85\u65F6\uFF08\u79D2\uFF09"), n("maxQueryChars", "\u5173\u952E\u8BCD\u6700\u957F\u5B57\u7B26\u6570"))
        ),
        card(
          "\u7ED3\u679C\u5C55\u793A",
          choose("\u968F\u56DE\u590D\u9644\u4E0A\u6765\u6E90", c.sources, { links: "\u7F51\u9875\u94FE\u63A5", domains: "\u4EC5\u57DF\u540D", none: "\u4E0D\u81EA\u52A8\u9644\u4E0A" }, (v) => patch({ sources: v })),
          pair(n("resultCount", "\u6BCF\u6B21\u6700\u591A\u8FD4\u56DE\u6761\u6570"), n("snippetChars", "\u6BCF\u6761\u6458\u5F55\u5B57\u7B26\u6570")),
          help("\u53EA\u4F20\u9012\u5F53\u524D\u6D88\u606F\u4E2D\u9009\u51FA\u7684\u516C\u5F00\u5173\u952E\u8BCD\u3002\u6A21\u578B\u53EF\u4EE5\u53C2\u8003\u6807\u9898\u4E0E\u6458\u5F55\uFF0C\u67E5\u5B8C\u540E\u4ECD\u53EF\u4FDD\u6301\u9759\u9ED8\u3002\u6765\u6E90\u53EA\u968F\u6700\u7EC8\u56DE\u590D\u53D1\u9001\u3002")
        )
      ),
      h5(
        "div",
        { className: "cim-mm" },
        card(
          "\u8BF7\u6C42\u9884\u7B97",
          n("dailyLimit", "\u5168\u90E8\u4F1A\u8BDD\u6BCF\u65E5\u5171\u4EAB\u989D\u5EA6"),
          pair(n("groupLimit", "\u6BCF\u7FA4\u6BCF\u65E5\u989D\u5EA6"), n("groupCooldown", "\u7FA4\u804A\u51B7\u5374\uFF08\u79D2\uFF09")),
          pair(n("ownerLimit", "\u4E3B\u4EBA\u6BCF\u65E5\u989D\u5EA6"), n("ownerCooldown", "\u4E3B\u4EBA\u51B7\u5374\uFF08\u79D2\uFF09")),
          help("\u5404\u4F1A\u8BDD\u5171\u4EAB\u603B\u989D\u3002\u51B7\u5374\u4ECE\u6700\u8FD1\u4E00\u6B21\u67E5\u8BE2\u5F00\u59CB\u8BA1\u7B97\uFF0C\u540C\u4E00\u8F6E\u5185\u7684\u8865\u5145\u67E5\u8BC1\u4ECD\u53D7\u5355\u8F6E\u548C\u6BCF\u65E5\u989D\u5EA6\u9650\u5236\u3002")
        ),
        card(
          "\u9690\u79C1\u4E0E\u6765\u6E90\u8FC7\u6EE4",
          words("blockedWords", "\u7981\u6B62\u5916\u53D1\u7684\u8BCD\u8BED"),
          words("allowDomains", "\u4EC5\u4FDD\u7559\u8FD9\u4E9B\u6765\u6E90\uFF08\u53EF\u7559\u7A7A\uFF09"),
          words("denyDomains", "\u6392\u9664\u6765\u6E90"),
          help("\u6BCF\u884C\u4E00\u9879\u3002\u57DF\u540D\u5305\u542B\u5B50\u57DF\uFF0C\u6392\u9664\u4F18\u5148\u3002\u6765\u6E90\u5728\u641C\u7D22\u8FD4\u56DE\u540E\u7B5B\u9009\uFF0C\u4E0D\u6539\u53D8\u5173\u952E\u8BCD\u7684\u63A5\u6536\u65B9\u3002\u57FA\u7840\u9690\u79C1\u8FC7\u6EE4\u59CB\u7EC8\u5F00\u542F\u3002")
        )
      )
    ),
    h5("div", null, h5("strong", null, "\u5DF2\u7ED1\u5B9A\u4F1A\u8BDD"), help("\u4F1A\u8BDD\u6A21\u5F0F\u4E0D\u80FD\u6269\u5927\u5168\u5C40\u6743\u9650\u3002\u6570\u5B57\u7559\u7A7A\u7EE7\u627F\u9ED8\u8BA4\u503C\u3002\u666E\u901A\u79C1\u804A\u4E0D\u5F00\u653E\u641C\u7D22\u3002")),
    h5("fieldset", { className: "cim-mm-columns cim-search-rooms", disabled: busy }, rows.map((r) => {
      const policy = searchPolicy(c, { searchEnabled: r.enabled, searchRule: r.rule, conversationType: r.group ? "group" : "direct" });
      const rule = (changes) => setRoom(r, { rule: { ...r.rule, ...changes } });
      return h5(
        "div",
        { className: "cim-card cim-mm-card", key: r.bindingKey },
        h5(
          "div",
          { className: "cim-mm-toolbar" },
          h5("label", { className: "cim-mm-toggle" }, h5("input", {
            type: "checkbox",
            checked: r.enabled,
            onChange: (e) => setRoom(r, { enabled: e.target.checked })
          }), r.title),
          h5("span", { className: "cim-tag info" }, "\u5DF2\u7528 " + r.used + " / " + (policy.dailyLimit || "\u2014"))
        ),
        choose("\u4F1A\u8BDD\u6A21\u5F0F", r.rule.mode ?? "", { "": "\u7EE7\u627F\u5168\u5C40", ...modes }, (v) => rule({ mode: v ? v : void 0 })),
        pair(
          number("\u6BCF\u65E5\u989D\u5EA6", r.rule.dailyLimit, searchRanges.groupLimit, (v) => rule({ dailyLimit: v }), r.group ? c.groupLimit : c.ownerLimit),
          number("\u51B7\u5374\uFF08\u79D2\uFF09", r.rule.cooldownSeconds, searchRanges.groupCooldown, (v) => rule({ cooldownSeconds: v }), r.group ? c.groupCooldown : c.ownerCooldown)
        ),
        h5(
          "div",
          { className: "cim-mm-actions cim-mm-help" },
          h5("span", null, "\u6A21\u5F0F \xB7 " + modes[policy.mode]),
          h5("span", null, "\u81EA\u4E3B\u5DE5\u5177 \xB7 " + status2(r.autoAllowed)),
          h5("span", null, "\u5FEB\u6377\u6307\u4EE4 \xB7 " + status2(r.manualAllowed))
        )
      );
    })),
    !rows.length && help("\u5C1A\u672A\u7ED1\u5B9A\u4E3B\u4EBA\u79C1\u804A\u6216 QQ \u7FA4\u3002"),
    h5(
      "div",
      { className: "cim-mm-actions" },
      h5("button", { className: "cim-btn", type: "button", disabled: busy, onClick: () => patch(searchDefaults()) }, "\u6062\u590D\u5168\u5C40\u9ED8\u8BA4\u503C"),
      h5("button", { className: "cim-btn primary", type: "submit", disabled: busy || !dirty }, "\u4FDD\u5B58\u641C\u7D22\u8BBE\u7F6E")
    )
  );
}

// src/client/tool-learning.ts
var React6 = __toESM(require("react"), 1);
var h6 = React6.createElement;
var outcome = { ok: "\u6709\u6548\u8FD4\u56DE", failed: "\u5931\u8D25", empty: "\u65E0\u7ED3\u679C", cancelled: "\u5DF2\u53D6\u6D88", sent: "\u4EC5\u9001\u8FBE", unknown: "\u672A\u6838\u5B9E" };
var slots = { none: "\u65E0\u53C2\u6570", place: "\u5730\u540D", math: "\u7B97\u5F0F", code: "\u516C\u5F00\u4EE3\u7801" };
var help2 = (text) => h6("div", { className: "cim-mm-help" }, text);
var field3 = (label2, control) => h6("label", { className: "cim-mm-field" }, label2, control);
var button2 = (name2, action) => h6("button", { type: "button", className: "cim-btn sm", onClick: action }, name2);
var percent = (value) => value === null ? "\u2014" : Math.round(value * 100) + "%";
var money = (value) => value === null ? "\u672A\u77E5" : "\xA5" + Number(value.toFixed(6));
var metric = (name2, value) => h6("div", null, h6("span", null, name2), h6("strong", null, value));
function ToolCard({ row: r, change, enabled, social }) {
  const [purpose2, setPurpose] = React6.useState(r.config.purpose ?? "");
  const s = r.stats;
  const canRoute = r.allowed && social && !!r.slots.length;
  const save = (e) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    change({
      action: "configure",
      id: r.id,
      price: data.get("price") ? Number(data.get("price")) : null,
      purpose: canRoute ? purpose2.trim() : "",
      slot: data.get("slot"),
      confirmed: data.has("confirmed")
    });
  };
  return h6(
    "section",
    { className: "cim-card cim-mm-card cim-learn-card" },
    h6(
      "div",
      { className: "cim-mm-toolbar" },
      h6("strong", null, r.name),
      h6("small", null, r.allowed ? r.learned ? "\u5DF2\u5BA1\u6838" : r.search ? "\u641C\u7D22" : "DSH" : "\u5F53\u524D\u4E0D\u53EF\u7528")
    ),
    r.config.purpose && h6("span", { className: "cim-learn-tag" }, r.config.purpose + " \xB7 " + slots[r.config.slot]),
    h6(
      "div",
      { className: "cim-learn-metrics" },
      metric("\u6210\u529F\u7387", percent(s.success)),
      metric("\u6709\u6548 / \u5DF2\u5224\u5B9A", s.ok + " / " + s.resolved),
      metric("\u6709\u7528 / \u8BC4\u4EF7", s.useful + " / " + s.votes),
      metric("\u7D2F\u8BA1\u4F30\u8D39", s.count ? money(s.cost) : "\u2014")
    ),
    help2("\u5171 " + s.count + " \u6B21 \xB7 \u5931\u8D25 " + s.failed + " \xB7 \u7A7A\u7ED3\u679C " + s.empty + " \xB7 \u4EC5\u9001\u8FBE " + s.sent + " \xB7 \u672A\u6838\u5B9E " + s.unknown + " \xB7 \u53D6\u6D88 " + s.cancelled),
    help2("\u6548\u679C\u4F30\u8BA1 " + (s.evidence ? percent(s.quality) : "\u5F85\u5B66\u4E60") + " \xB7 \u5355\u4EF7 " + money(r.config.price) + (s.costPerSuccess != null ? " \xB7 \u6BCF\u6B21\u6210\u529F " + money(s.costPerSuccess) : " \xB7 \u672A\u4F30\u8D39 " + s.unpriced + " \u6B21") + (s.averageMs !== null ? " \xB7 \u5E73\u5747 " + s.averageMs + " ms" : "")),
    s.count > 0 && h6(
      "details",
      null,
      h6("summary", null, "\u6700\u8FD1\u8C03\u7528\u4E0E\u6548\u679C\u53CD\u9988"),
      r.recent.map((t) => h6(
        "div",
        { className: "cim-learn-vote", key: t.id },
        h6("span", null, new Date(t.at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) + " \xB7 " + outcome[t.outcome] + " \xB7 " + money(t.cost)),
        t.voted !== void 0 ? h6("strong", null, t.voted ? "\u6709\u7528" : "\u65E0\u7528") : enabled && h6(
          "div",
          { className: "cim-mm-actions" },
          ...[true, false].map((useful) => h6("button", {
            type: "button",
            key: String(useful),
            className: "cim-btn sm",
            onClick: () => change({ action: "feedback", id: r.id, trial: t.id, useful })
          }, useful ? "\u6709\u7528" : "\u65E0\u7528"))
        )
      ))
    ),
    (r.allowed || r.config.purpose || r.config.price !== null) && h6(
      "details",
      null,
      h6("summary", null, canRoute ? "\u8BBE\u7F6E\u5355\u4EF7\u4E0E\u7B49\u4EF7\u7528\u9014" : "\u8BBE\u7F6E\u5355\u4EF7"),
      h6(
        "form",
        { onSubmit: save },
        field3(
          r.search ? "\u6BCF\u6B21\u8FD4\u56DE\u975E\u7A7A\u6765\u6E90\u7684\u4EF7\u683C\uFF08\u5143\uFF09" : "\u6BCF\u6B21\u5C1D\u8BD5\u7684\u4F30\u7B97\u5355\u4EF7\uFF08\u5143\uFF09",
          h6("input", {
            name: "price",
            className: "cim-input",
            type: "number",
            min: 0,
            max: 1e4,
            step: 1e-6,
            defaultValue: r.config.price ?? "",
            placeholder: "\u7559\u7A7A\u4E3A\u672A\u77E5\uFF0C\u514D\u8D39\u586B 0"
          })
        ),
        canRoute && field3("\u540C\u7528\u9014\u540D\u79F0\uFF08\u7559\u7A7A\u9000\u51FA\u81EA\u52A8\u9009\u62E9\uFF09", h6("input", {
          className: "cim-input",
          maxLength: 12,
          value: purpose2,
          placeholder: "\u4F8B \u67E5\u5929\u6C14",
          onChange: (e) => setPurpose(e.target.value)
        })),
        canRoute && !!purpose2 && field3("\u53C2\u6570" + (r.param ? " \xB7 " + r.param : ""), h6("select", {
          name: "slot",
          className: "cim-select",
          defaultValue: r.config.slot ?? r.slots[0]
        }, r.slots.map((s2) => h6("option", { key: s2, value: s2 }, slots[s2])))),
        canRoute && !!purpose2 && h6(
          "label",
          { className: "cim-mm-toggle" },
          h6("input", { type: "checkbox", name: "confirmed", required: true }),
          "\u5DF2\u6838\u5B9E\u53EA\u8BFB\u3001\u5BF9\u8C61\u4E0E\u8303\u56F4\u4E00\u81F4\uFF0C\u5141\u8BB8\u5728\u672C\u7FA4\u516C\u5F00\u67E5\u8BE2\u548C\u56DE\u590D"
        ),
        !canRoute && r.config.purpose && help2("\u6B64\u5165\u53E3\u5DF2\u5931\u6548\uFF0C\u4FDD\u5B58\u5C06\u89E3\u9664\u7528\u9014\u5173\u8054\u3002"),
        h6("button", { className: "cim-btn primary", type: "submit" }, "\u4FDD\u5B58\u6B64\u5165\u53E3")
      )
    )
  );
}
function LearningPanel() {
  const [state, setState] = React6.useState();
  const [busy, setBusy] = React6.useState(false);
  const [notice2, setNotice] = React6.useState("");
  const [filter, setFilter] = React6.useState("");
  async function sync(key = "", patch) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await apiJson("/tool-learning?key=" + encodeURIComponent(key), patch ? {
        method: "PATCH",
        body: JSON.stringify({ key, session: state?.session, revision: state?.revision, ...patch })
      } : {});
      if (!data.ok) throw new Error(data.error || "\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5");
      setState(data);
      setNotice(patch ? "\u5DF2\u4FDD\u5B58\u5230\u5F53\u524D\u4F1A\u8BDD\u3002" : "");
    } catch (e) {
      setNotice(e.message || "\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\u5DE5\u5177\u6570\u636E");
    } finally {
      setBusy(false);
    }
  }
  React6.useEffect(() => {
    void sync();
  }, []);
  const change = (body) => void sync(state?.key, body);
  const rows = state?.rows ?? [];
  const b = state?.bindings.find((r) => r.key === state.key);
  const show = rows.filter((r) => (r.name + " " + (r.hint ?? "") + " " + (r.config.purpose ?? "")).toLowerCase().includes(filter.toLowerCase())).sort((a, b2) => Number(!!b2.config.purpose) - Number(!!a.config.purpose) || b2.stats.count - a.stats.count || Number(b2.allowed) - Number(a.allowed));
  return h6(
    "div",
    { className: "cim-mm cim-search cim-learning" },
    h6("div", { className: "cim-mm-toolbar" }, h6("strong", null, "\u5DE5\u5177\u6548\u679C\u4E0E\u6210\u672C"), h6(
      "div",
      { className: "cim-mm-actions" },
      b && h6(
        "select",
        {
          className: "cim-select",
          "aria-label": "\u7EDF\u8BA1\u4F1A\u8BDD",
          value: state.key,
          disabled: busy,
          onChange: (e) => {
            setFilter("");
            void sync(e.target.value);
          }
        },
        state.bindings.map((row) => h6("option", { key: row.key, value: row.key }, (row.group ? "\u7FA4\u804A \xB7 " : "\u79C1\u804A \xB7 ") + (row.title || row.key)))
      ),
      button2("\u5237\u65B0", () => void sync(state?.key))
    )),
    notice2 && h6("div", { className: "cim-mm-notice", role: "status" }, notice2),
    !state?.rows ? help2(!state ? "\u6B63\u5728\u8BFB\u53D6\u2026" : "\u8BF7\u5148\u7ED1\u5B9A QQ \u4F1A\u8BDD\u3002") : h6(
      "fieldset",
      { className: "cim-mm", disabled: busy },
      h6(
        "div",
        { className: "cim-search-meter" },
        h6(
          "div",
          { className: "cim-mm-toolbar" },
          h6("strong", null, state.enabled ? "\u6548\u679C\u5B66\u4E60\u4E2D" : "\u5DF2\u6682\u505C\u8BB0\u5F55\u4E0E\u62E9\u4F18"),
          h6(
            "div",
            { className: "cim-mm-actions" },
            button2(state.enabled ? "\u6682\u505C" : "\u6062\u590D", () => change({ action: "settings", enabled: !state.enabled, costWeight: state.costWeight })),
            button2("\u6E05\u7A7A\u672C\u4F1A\u8BDD", () => {
              if (window.confirm("\u5220\u9664\u672C\u4F1A\u8BDD\u7684\u7EDF\u8BA1\u3001\u8D39\u7387\u4E0E\u7528\u9014\u5173\u8054\uFF1F\u539F\u6709\u5DE5\u5177\u6743\u9650\u4E0D\u53D8\u3002")) change({ action: "clear" });
            })
          )
        ),
        help2("\u6BCF\u4E2A\u5165\u53E3\u4FDD\u7559\u6700\u8FD1 40 \u6B21\u3002\u6210\u529F\u7387\u53EA\u542B\u6709\u660E\u786E\u7ED3\u679C\u7684\u8C03\u7528\u3002\u6BCF\u6B21\u8BC4\u4EF7\u66FF\u4EE3\u8BE5\u6B21\u81EA\u52A8\u5224\u65AD\uFF0C\u5F71\u54CD\u540E\u7EED\u6392\u5E8F\u3002\u4F30\u8D39\u4E0D\u542B\u6A21\u578B\u7528\u91CF\u548C\u672A\u77E5\u8D39\u7528\u3002"),
        b?.group && h6(
          "div",
          { className: "cim-mm-actions" },
          "\u6210\u672C\u6743\u91CD",
          h6(
            "select",
            {
              className: "cim-select",
              value: state.costWeight,
              "aria-label": "\u6210\u672C\u6743\u91CD",
              onChange: (e) => change({ action: "settings", enabled: state.enabled, costWeight: Number(e.target.value) })
            },
            [0, 10, 20, 30, 40, 50].map((w) => h6("option", { key: w, value: w }, w === 0 ? "\u53EA\u770B\u6548\u679C" : w + " \u5206"))
          ),
          help2("\u5355\u4EF7 0.01 \u5143\u6263\u4E00\u534A\uFF0C\u672A\u77E5\u4EF7\u683C\u6309\u6700\u9AD8\u6263\u5206\u3002")
        )
      ),
      !state.connected && help2("\u4F1A\u8BDD\u6216 Core \u672A\u8FDE\u63A5\uFF0C\u6682\u65F6\u65E0\u6CD5\u6838\u9A8C\u5DE5\u5177\u3002"),
      b?.group && help2(state.social ? "\u7ED9\u7B49\u4EF7\u5165\u53E3\u8BBE\u7F6E\u76F8\u540C\u7684\u7528\u9014\u540D\u548C\u53C2\u6570\u3002\u7FA4\u53CB @\u666E\u8D5B\u73C2 \u8C03\u7528 \u7528\u9014\u540D \u53C2\u6570 \u65F6\u53EA\u9009\u4E00\u4E2A\u3002\u6307\u5B9A\u673A\u5668\u4EBA\u522B\u540D\u5219\u4E0D\u66FF\u6362\u3002" : "\u8981\u6BD4\u8F83\u7FA4\u673A\u5668\u4EBA\u4E0E\u63D2\u4EF6\uFF0C\u8BF7\u5148\u5728\u793E\u4F1A\u5B66\u4E60\u4E2D\u5F00\u542F\u672C\u7FA4\u89C2\u5BDF\u5E76\u5BA1\u6838\u6307\u4EE4\u3002"),
      !!state.observed?.length && h6("div", { className: "cim-mm-notice" }, "\u5DF2\u89C2\u5BDF\u5230 " + state.observed.join("\u3001") + " \u7684\u672A\u5BA1\u6838\u793A\u8303\uFF0C\u4E0D\u8BA1\u5165\u8C03\u7528\u548C\u6392\u540D\u3002"),
      state.overlaps?.map((o) => h6(
        "div",
        { className: "cim-mm-notice", key: o.hint },
        "\u53EF\u80FD\u540C\u7528\u9014 \xB7 " + o.hint,
        help2(o.names.join("\u3001") + (o.observed ? " \u4E0E\u7FA4\u5185\u793A\u8303" : "") + "\u3002\u63D0\u793A\u53EA\u7528\u4E8E\u6838\u5BF9\uFF0C\u4E0D\u81EA\u52A8\u5408\u5E76\u6743\u9650\u3002")
      )),
      state.ranking?.map((r) => h6(
        "div",
        { className: "cim-mm-notice", key: r.purpose },
        h6("strong", null, r.purpose + " \xB7 " + (state.enabled ? "\u53C2\u8003\u987A\u5E8F" : "\u6682\u505C")),
        r.order.length ? h6("div", { className: "cim-learn-order" }, r.order.map((o) => h6(
          "div",
          { key: o.id },
          h6("span", null, o.name),
          h6("progress", { max: 100, value: Math.max(0, o.score), "aria-label": o.name + " \u7EFC\u5408\u8BC4\u5206" }),
          h6("span", null, o.score.toFixed(1) + " \u5206")
        ))) : help2("\u6CA1\u6709\u53EF\u7528\u5165\u53E3")
      )),
      h6("input", {
        type: "search",
        className: "cim-input",
        placeholder: "\u7B5B\u9009\u5DE5\u5177\u540D\u6216\u7528\u9014",
        "aria-label": "\u7B5B\u9009\u5DE5\u5177\u540D\u6216\u7528\u9014",
        value: filter,
        onChange: (e) => setFilter(e.target.value)
      }),
      !show.length && help2("\u6682\u65E0\u5339\u914D\u5165\u53E3\u3002"),
      h6("div", { className: "cim-mm-columns" }, show.map((row) => h6(ToolCard, {
        key: state.key + row.id + JSON.stringify(row.config),
        row,
        enabled: state.enabled,
        social: state.social,
        change
      })))
    )
  );
}

// src/client/styles.ts
var STYLE_ID = "dsh-companion-im-styles";
var COMPANION_IM_CSS = `
.cim-reset {
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--dsw-alias-text-primary, #e6eaf2);
}
.cim-reset * { box-sizing: border-box; }

/* Session row leading badge */
.cim-row-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 700;
  margin-right: 4px;
  flex-shrink: 0;
  background: rgba(18, 183, 245, 0.16);
  color: #12b7f5;
  border: 1px solid rgba(18, 183, 245, 0.36);
}
.cim-row-badge.cim-group {
  background: rgba(139, 92, 246, 0.16);
  color: #a78bfa;
  border-color: rgba(139, 92, 246, 0.36);
}
.cim-row-badge.cim-muted {
  opacity: 0.55;
}

/* Session header action pills */
.cim-header-bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.cim-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.28));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 190, 0.1));
  color: var(--dsw-alias-text-primary, inherit);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.cim-pill:hover {
  border-color: rgba(18, 183, 245, 0.55);
  background: rgba(18, 183, 245, 0.12);
}
.cim-pill.cim-active {
  background: rgba(18, 183, 245, 0.16);
  border-color: rgba(18, 183, 245, 0.48);
  color: #38bdf8;
}
.cim-pill.cim-warn {
  background: rgba(245, 158, 11, 0.14);
  border-color: rgba(245, 158, 11, 0.4);
  color: #fbbf24;
}
.cim-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
  background: #94a3b8;
}
.cim-dot.online { background: #22c55e; box-shadow: 0 0 6px rgba(34, 197, 94, 0.65); }
.cim-dot.connecting { background: #f59e0b; }
.cim-dot.error { background: #ef4444; }

/* Input dock strip above composer */
.cim-input-dock {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px;
  margin-bottom: 6px;
  border-radius: 8px;
  font-size: 11.5px;
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.08));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
}
.cim-input-dock-left, .cim-input-dock-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cim-muted-text {
  color: var(--dsw-alias-text-secondary, rgba(155, 165, 185, 0.88));
  font-size: 11.5px;
}

/* Turn tail receipt chip */
.cim-turn-tail {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--dsw-alias-text-secondary, rgba(155, 165, 185, 0.9));
}
.cim-turn-tail summary {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.24));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.07));
  list-style: none;
}
.cim-turn-tail-body {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.05));
  display: flex;
  flex-direction: column;
  gap: 5px;
}

/* Right Sidebar IM Pane (session-window coupled IM) */
.cim-right-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-surface-primary, transparent);
}
.cim-pane-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  flex-shrink: 0;
}
.cim-pane-title {
  font-weight: 600;
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cim-subtabs {
  display: flex;
  gap: 4px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.18));
  flex-shrink: 0;
}
.cim-subtab {
  border: none;
  background: transparent;
  color: var(--dsw-alias-text-secondary, rgba(160, 170, 190, 0.9));
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.cim-subtab.active {
  background: rgba(18, 183, 245, 0.16);
  color: #38bdf8;
}

/* QQ-style bubble stream */
.cim-chat-stream {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cim-msg-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  max-width: 100%;
}
.cim-msg-row.outbound {
  flex-direction: row-reverse;
}
.cim-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  background: linear-gradient(135deg, #3b82f6, #06b6d4);
  color: #fff;
}
.cim-msg-row.outbound .cim-avatar {
  background: linear-gradient(135deg, #8b5cf6, #ec4899);
}
.cim-msg-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 82%;
  min-width: 0;
}
.cim-msg-row.outbound .cim-msg-col {
  align-items: flex-end;
}
.cim-msg-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--dsw-alias-text-secondary, rgba(155, 165, 185, 0.85));
}
.cim-bubble {
  padding: 8px 11px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.5;
  word-break: break-word;
  white-space: pre-wrap;
  background: var(--dsw-alias-surface-secondary, rgba(130, 145, 175, 0.14));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
}
.cim-msg-row.inbound .cim-bubble {
  border-top-left-radius: 3px;
}
.cim-msg-row.outbound .cim-bubble {
  border-top-right-radius: 3px;
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.22), rgba(59, 130, 246, 0.22));
  border-color: rgba(56, 189, 248, 0.38);
}
.cim-msg-row.proactive .cim-bubble {
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.22), rgba(236, 72, 153, 0.18));
  border-color: rgba(192, 132, 252, 0.45);
}
.cim-msg-row.skipped .cim-bubble {
  opacity: 0.58;
  border-style: dashed;
}
.cim-bubble-img {
  max-width: 180px;
  max-height: 180px;
  border-radius: 8px;
  display: block;
}
.cim-bubble-voice {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.cim-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 500;
  background: rgba(148, 163, 184, 0.16);
  color: var(--dsw-alias-text-secondary, #cbd5e1);
}
.cim-tag.ok { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
.cim-tag.warn { background: rgba(245, 158, 11, 0.16); color: #fbbf24; }
.cim-tag.err { background: rgba(239, 68, 68, 0.16); color: #f87171; }
.cim-tag.info { background: rgba(56, 189, 248, 0.16); color: #38bdf8; }
.cim-tag.purple { background: rgba(168, 85, 247, 0.18); color: #c084fc; }

/* Composer */
.cim-composer {
  padding: 10px;
  border-top: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}
.cim-composer-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.cim-composer-row {
  display: flex;
  gap: 6px;
  align-items: flex-end;
}
.cim-textarea, .cim-input, .cim-select {
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.1));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.28));
  color: var(--dsw-alias-text-primary, inherit);
  border-radius: 8px;
  font-size: 12.5px;
  padding: 6px 9px;
  outline: none;
}
.cim-textarea:focus, .cim-input:focus, .cim-select:focus {
  border-color: #38bdf8;
}
.cim-textarea {
  flex: 1;
  min-height: 36px;
  max-height: 110px;
  resize: vertical;
  font-family: inherit;
}
.cim-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.28));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.14));
  color: var(--dsw-alias-text-primary, inherit);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}
.cim-btn:hover { border-color: rgba(56, 189, 248, 0.6); }
.cim-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.cim-btn.primary {
  background: linear-gradient(135deg, #0ea5e9, #3b82f6);
  border-color: transparent;
  color: #fff;
}
.cim-btn.danger {
  background: rgba(239, 68, 68, 0.16);
  border-color: rgba(239, 68, 68, 0.42);
  color: #f87171;
}
.cim-btn.sm { padding: 3px 8px; font-size: 11.5px; border-radius: 6px; }

/* Cards, Gauges, Grids */
.cim-card {
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.24));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.06));
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cim-card-title {
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cim-meter {
  height: 6px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.2);
  overflow: hidden;
}
.cim-meter-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #38bdf8, #818cf8);
}

/* Full-page 3-column IM workbench */
.cim-workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  overflow: hidden;
}
.cim-wb-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  flex-shrink: 0;
}
.cim-wb-tabs {
  display: flex;
  gap: 6px;
}
.cim-wb-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 260px 1fr 300px;
  overflow: hidden;
}
.cim-wb-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  border-right: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.18));
}
.cim-wb-col:last-child { border-right: none; }
.cim-contact-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 10px 12px;
  cursor: pointer;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.12));
  transition: background 0.12s ease;
}
.cim-contact-item:hover { background: rgba(120, 140, 180, 0.1); }
.cim-contact-item.active { background: rgba(18, 183, 245, 0.14); }
.cim-scroll-page {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1080px;
}
.cim-sticker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 8px;
}
.cim-sticker-tile {
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.24));
  border-radius: 8px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.06));
}
.cim-sticker-tile img {
  width: 52px;
  height: 52px;
  object-fit: contain;
  border-radius: 4px;
}
.cim-qr-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 16px;
  border-radius: 10px;
  border: 1px dashed rgba(56, 189, 248, 0.45);
  background: rgba(14, 165, 233, 0.06);
}
.cim-qr-box img {
  width: 196px;
  height: 196px;
  border-radius: 8px;
  background: #fff;
  padding: 6px;
}
.cim-wb-tabs, .cim-wb-topbar { flex-wrap: wrap; }
.cim-mm { display: grid; gap: 14px; }
.cim-learning fieldset { min-width: 0; border: 0; padding: 0; margin: 0; }
.cim-learning .cim-select { max-width: 100%; width: auto; }
.cim-learning .cim-mm-actions, .cim-learn-card { min-width: 0; overflow-wrap: anywhere; }
.cim-learn-card { font-variant-numeric: tabular-nums; container-type: inline-size; }
.cim-learn-card form { display: grid; gap: 6px; }
.cim-learn-card summary { font-weight: 500; }
.cim-learn-card small, .cim-learn-tag { font-size: 11px; background: rgba(14,165,233,.11); padding: 4px 8px; border-radius: 7px; }
.cim-learn-tag { align-self: flex-start; }
.cim-learn-metrics { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; }
@container (max-width: 360px) { .cim-learn-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.cim-learn-order { display:grid; gap:8px; margin:10px 0 4px; }
.cim-learn-order > div { display:grid; grid-template-columns:minmax(96px,1fr) minmax(45px,2fr) auto; gap:10px; align-items:center; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
.cim-learn-order progress { width:100%; height:8px; accent-color:#7290b4; }
.cim-learn-order > div:first-child progress { accent-color:#27c7ac; }
.cim-learn-metrics > div { display: grid; gap: 4px; padding: 9px; border-radius: 9px; background: rgba(125,145,180,.09); }
.cim-learn-metrics span { font-size: 11px; opacity: .8; }
.cim-learn-metrics strong { font-size: 16px; font-weight: 550; }
.cim-learn-vote { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; padding: 8px 0; font-size: 12px; border-bottom: 1px solid rgba(125,145,180,.15); }
.cim-search { margin: 0 auto; max-width: 1140px; width: 100%; }
.cim-search .cim-mm { min-width: 0; }
.cim-search .cim-search-rooms { grid-template-columns: repeat(auto-fit,minmax(min(400px,100%),1fr)); }
.cim-search .cim-card { display: flex; flex-direction: column; }
.cim-search .cim-textarea { min-height: 54px; resize: vertical; width: 100%; }
.cim-search .cim-mm-toggle { overflow-wrap: anywhere; }
.cim-search-meter { padding: 16px 18px; border: 1px solid rgba(14,165,233,.24); border-radius: 12px; background: rgba(14,165,233,.055); font-variant-numeric: tabular-nums; }
.cim-search-meter progress { display: block; width: 100%; height: 8px; margin: 10px 0; accent-color: #0ea5e9; }
.cim-mm-columns, .cim-assets-layout { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr)); align-items: start; min-width: 0; border: 0; padding: 0; margin: 0; }
.cim-mm-card { min-width: 0; gap: 14px; padding: 18px; font-size: 13px; }
.cim-mm-card h3 { font-size: 15px; letter-spacing: .02em; margin: 0; }
.cim-mm-field { display: grid; gap: 6px; font-size: 12px; font-weight: 500; min-width: 0; }
.cim-mm-field input, .cim-mm-field select { width: 100%; min-width: 0; }
.cim-mm-toggle, .cim-mm-actions, .cim-mm-toolbar, .cim-mm-secret, .cim-mm-langs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cim-mm-toggle { cursor: pointer; overflow-wrap: anywhere; flex-wrap: nowrap; }
.cim-mm input { accent-color: #0ea5e9; }
.cim-mm-toolbar { justify-content: space-between; gap: 10px; }
.cim-mm-secret { align-items: flex-end; }
.cim-mm-secret label, .cim-mm-actions input { flex: 1; min-width: 100px; }
.cim-mm-pair { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(145px,100%),1fr)); gap: 12px; }
.cim-mm-help { font-size: 12px; opacity: .8; line-height: 1.65; overflow-wrap: anywhere; }
.cim-mm-notice { border-left: 3px solid #38bdf8; padding: 9px 12px; font-size: 12px; background: rgba(14,165,233,.07); }
.cim-mm-groups { display: grid; gap: 10px; max-height: 190px; overflow-y: auto; }
.cim-mm-grid { display: grid; grid-template-columns: repeat(auto-fill,minmax(88px,1fr)); gap: 10px; }
.cim-mm-tile { display: grid; gap: 6px; padding: 8px; border: 1px solid transparent; border-radius: 10px; background: rgba(120,140,180,.09); color: inherit; cursor: pointer; min-width: 0; }
.cim-mm-tile small { opacity: .75; }
.cim-mm-tile span { font-size: 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cim-mm-tile img { width: 100%; height: 78px; object-fit: contain; }
.cim-mm-tile[aria-pressed=true], .cim-mm-tile:hover { border-color: #38bdf8; }
.cim-mm-editor { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; border-radius: 10px; background: rgba(14,165,233,.06); padding: 12px; }
.cim-mm-editor img { width: 105px; height: 105px; object-fit: contain; }
.cim-mm-editor > div { display: grid; flex: 1; gap: 10px; min-width: min(200px,100%); }
.cim-mm-card summary { cursor: pointer; }
.cim-mm-card details label { margin-top: 10px; }
@media (max-width: 980px) {
  .cim-wb-grid { grid-template-columns: 220px 1fr; }
  .cim-wb-col.cim-inspector { display: none; }
}
`;
function installCompanionImStyles() {
  if (typeof document === "undefined") return () => {
  };
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    el.textContent = COMPANION_IM_CSS;
    document.head.appendChild(el);
  }
  return () => {
  };
}

// src/client/index.ts
var h7 = React7.createElement;
var name = "dsh-companion-im";
var inject = ["slots"];
var PANEL_ID = "companion-im";
var RIGHT_TAB_ID = "dsh-companion-im";
var RIGHT_TAB_KIND = "companion-im";
function safeGetClientService(ctx, serviceName) {
  if (!ctx) return void 0;
  if (typeof ctx.get === "function") return ctx.get(serviceName);
  return ctx[serviceName];
}
function openRightImPane(ctx) {
  try {
    const sr = safeGetClientService(ctx, "sidebarRight");
    if (sr && typeof sr.openTab === "function") {
      sr.openTab(RIGHT_TAB_KIND);
    }
  } catch {
  }
}
function SessionRowQqBadge(props) {
  const state = useImStore();
  if (!props.sessionId) return null;
  const binding = state.bindings.find((b) => b.sessionId === props.sessionId);
  if (!binding) return null;
  const cls = [
    "cim-row-badge",
    binding.conversationType === "group" ? "cim-group" : "",
    !binding.syncEnabled ? "cim-muted" : ""
  ].filter(Boolean).join(" ");
  return h7(
    "span",
    {
      className: cls,
      title: `${binding.title} \xB7 ${binding.syncEnabled ? "QQ \u540C\u6B65\u5F00\u542F" : "\u4EC5\u672C\u5730\u8C03\u8BD5"}`
    },
    binding.conversationType === "group" ? "\u7FA4" : "QQ"
  );
}
function makeSessionHeaderActions(ctx) {
  return function SessionHeaderImActions(props) {
    const state = useImStore();
    const sessionId = props.sessionId;
    React7.useEffect(() => {
      if (sessionId) void imStore.loadSession(sessionId);
    }, [sessionId]);
    if (!sessionId) return null;
    const detail = state.sessionsById[sessionId];
    const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;
    const bot = detail?.bot ?? (binding ? state.bots.find((b) => b.botId === binding.botId) ?? null : null);
    const life = detail?.companionSnapshot?.lifeState;
    return h7(
      "div",
      { className: "cim-reset cim-header-bar" },
      binding ? h7(
        "button",
        {
          type: "button",
          className: `cim-pill ${binding.syncEnabled ? "cim-active" : "cim-warn"}`,
          title: "\u70B9\u51FB\u5207\u6362\u662F\u5426\u5C06\u5F53\u524D\u4F1A\u8BDD\u56DE\u590D\u540C\u6B65\u53D1\u5F80 QQ",
          onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled })
        },
        h7("span", {
          className: `cim-dot ${bot?.connectionState === "connected" ? "online" : bot?.connectionState ?? ""}`
        }),
        binding.syncEnabled ? `${binding.conversationType === "group" ? "QQ\u7FA4" : "QQ"} \u540C\u6B65\u4E2D` : "QQ \u4EC5\u672C\u5730"
      ) : null,
      life ? h7(
        "span",
        { className: "cim-pill", title: `\u7CBE\u529B ${Math.round(Number(life.energy ?? 0))}% \xB7 ${life.sleepState}` },
        `${life.moodDesc ?? "\u5E73\u9759"} \xB7 \u26A1${Math.round(Number(life.energy ?? 0))}`
      ) : null,
      h7(
        "button",
        {
          type: "button",
          className: "cim-pill cim-active",
          title: "\u5728\u4F1A\u8BDD\u53F3\u4FA7\u505C\u9760\u680F\u6253\u5F00\u4F34\u4FA3 IM \u5B9E\u65F6\u6C14\u6CE1\u7A97\u53E3",
          onClick: () => openRightImPane(ctx)
        },
        h7(CompanionImIcon, { size: 13 }),
        "\u4F34\u4FA3 IM"
      )
    );
  };
}
function TurnTailDeliveryReceipt(props) {
  const state = useImStore();
  const sessionId = props.sessionId;
  if (!sessionId) return null;
  const detail = state.sessionsById[sessionId];
  if (!detail || detail.timeline.length === 0) return null;
  const outboundEntries = detail.timeline.filter((e) => e.direction === "outbound");
  if (outboundEntries.length === 0) return null;
  let matched = null;
  const turnItems = Array.isArray(props.turn?.items) ? props.turn.items : [];
  const turnText = turnItems.map((it) => typeof it?.text === "string" ? it.text : "").join("\n").trim();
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
  const statusLabel = matched.status === "interrupted" ? `\u5DF2\u4E2D\u65AD (${deliveredCount}/${totalCount} \u6C14\u6CE1)` : matched.status === "dry_run" ? `\u8BD5\u8FD0\u884C (${totalCount} \u6C14\u6CE1)` : matched.status === "failed" ? `\u53D1\u9001\u5931\u8D25` : `IM \u6295\u9012 ${deliveredCount}/${totalCount} \u6C14\u6CE1`;
  return h7(
    "details",
    { className: "cim-reset cim-turn-tail" },
    h7(
      "summary",
      null,
      h7("span", { className: `cim-dot ${matched.status === "failed" ? "error" : "online"}` }),
      statusLabel,
      matched.moodDesc ? h7("span", { className: "cim-tag" }, matched.moodDesc) : null,
      matched.source === "proactive_outbox" ? h7("span", { className: "cim-tag purple" }, "\u4E3B\u52A8\u642D\u8BDD") : null
    ),
    h7(
      "div",
      { className: "cim-turn-tail-body" },
      matched.bubbles.map(
        (b, i) => h7(
          "div",
          { key: i, style: { display: "flex", gap: 6, alignItems: "baseline" } },
          h7("span", { className: b.delivered !== false ? "cim-tag ok" : "cim-tag warn" }, `#${i + 1}`),
          h7(
            "span",
            null,
            b.kind === "sticker" ? `[\u8868\u60C5:${b.tag ?? ""}]` : b.kind === "voice" ? `[\u8BED\u97F3] ${b.text ?? ""}` : b.kind === "image" ? `[\u56FE\u7247] ${b.text ?? ""}` : b.text ?? ""
          )
        )
      )
    )
  );
}
function passiveWindowLabel(binding) {
  const max = binding.conversationType === "group" ? 5 : 4;
  const winMs = binding.conversationType === "group" ? 5 * 6e4 : 60 * 6e4;
  const fresh = Boolean(
    binding.lastPassiveMsgId && binding.lastPassiveMsgAt && Date.now() - binding.lastPassiveMsgAt < winMs && binding.lastPassiveUsedCount < max
  );
  if (fresh) {
    const left = Math.max(0, max - binding.lastPassiveUsedCount);
    return { text: `\u514D\u8D39\u88AB\u52A8\u7A97 ${left}/${max}`, fresh: true };
  }
  return { text: "\u88AB\u52A8\u7A97\u5DF2\u8FC7\u671F(\u4E3B\u52A8\u914D\u989D)", fresh: false };
}
function makeSessionInputDock(ctx) {
  return function SessionInputImDock(props) {
    const state = useImStore();
    const sessionId = props.sessionId;
    if (!sessionId) return null;
    const detail = state.sessionsById[sessionId];
    const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;
    const pendingOutboxCount = detail?.companionSnapshot?.pendingOutbox?.length ?? 0;
    if (!binding && pendingOutboxCount === 0) return null;
    return h7(
      "div",
      { className: "cim-reset cim-input-dock" },
      h7(
        "div",
        { className: "cim-input-dock-left" },
        binding ? h7(
          React7.Fragment,
          null,
          h7("span", { className: "cim-tag info" }, binding.conversationType === "group" ? "QQ \u7FA4\u804A" : "QQ \u79C1\u804A"),
          h7("span", { style: { fontWeight: 500 } }, binding.title),
          (() => {
            const pw = passiveWindowLabel(binding);
            return h7("span", { className: `cim-tag ${pw.fresh ? "ok" : "warn"}` }, pw.text);
          })(),
          h7("span", { className: "cim-muted-text" }, `Preset: ${binding.presetId}`)
        ) : null,
        pendingOutboxCount > 0 ? h7("span", { className: "cim-tag purple" }, `\u5F85\u53D1\u4E3B\u52A8\u642D\u8BDD ${pendingOutboxCount}`) : null
      ),
      h7(
        "div",
        { className: "cim-input-dock-right" },
        binding ? h7(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled })
          },
          binding.syncEnabled ? "\u53D1\u5F80 QQ\uFF1A\u5F00" : "\u53D1\u5F80 QQ\uFF1A\u5173\uFF08\u4EC5\u672C\u5730\uFF09"
        ) : null,
        h7(
          "button",
          {
            type: "button",
            className: "cim-btn sm primary",
            onClick: () => openRightImPane(ctx)
          },
          "\u6253\u5F00\u6C14\u6CE1 IM"
        )
      )
    );
  };
}
function SessionImRightPane(props) {
  const state = useImStore();
  const sessionId = props.sessionId ?? "";
  const [subTab, setSubTab] = React7.useState("chat");
  const [bindBotId, setBindBotId] = React7.useState("");
  const [bindType, setBindType] = React7.useState("direct");
  const [bindChatId, setBindChatId] = React7.useState("");
  const [bindMsg, setBindMsg] = React7.useState(null);
  const [editingTitle, setEditingTitle] = React7.useState(false);
  const [titleDraft, setTitleDraft] = React7.useState("");
  React7.useEffect(() => {
    if (sessionId) void imStore.loadSession(sessionId, true);
  }, [sessionId]);
  React7.useEffect(() => {
    if (!bindBotId && state.bots.length > 0) {
      setBindBotId(state.bots[0].botId);
    }
  }, [bindBotId, state.bots]);
  const detail = sessionId ? state.sessionsById[sessionId] ?? null : null;
  const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;
  const handleBind = async () => {
    if (!sessionId || !bindBotId || !bindChatId.trim()) {
      setBindMsg("\u8BF7\u9009\u62E9\u673A\u5668\u4EBA\u5E76\u8F93\u5165 QQ \u7528\u6237/\u7FA4 OpenID");
      return;
    }
    const res = await imStore.bindSession({
      sessionId,
      botId: bindBotId,
      conversationType: bindType,
      chatId: bindChatId.trim(),
      syncEnabled: true
    });
    setBindMsg(res.ok ? "\u7ED1\u5B9A\u6210\u529F\uFF01\u73B0\u5728\u672C\u4F1A\u8BDD\u5C06\u4E0E\u8BE5 QQ \u5B9E\u65F6\u53CC\u5411\u540C\u6B65\u3002" : res.error ?? "\u7ED1\u5B9A\u5931\u8D25");
    if (res.ok) setSubTab("chat");
  };
  const saveTitleRename = async () => {
    if (!binding || !titleDraft.trim()) {
      setEditingTitle(false);
      return;
    }
    await imStore.updateBinding(binding.bindingKey, { title: titleDraft.trim() });
    setEditingTitle(false);
  };
  return h7(
    "div",
    { className: "cim-reset cim-right-pane" },
    h7(
      "div",
      { className: "cim-pane-header" },
      h7(
        "div",
        { className: "cim-pane-title" },
        h7(CompanionImIcon, { size: 15 }),
        editingTitle && binding ? h7("input", {
          className: "cim-input",
          style: { padding: "2px 6px", fontSize: 12, width: 140 },
          value: titleDraft,
          autoFocus: true,
          onChange: (e) => setTitleDraft(e.target.value),
          onBlur: () => void saveTitleRename(),
          onKeyDown: (e) => {
            if (e.key === "Enter") void saveTitleRename();
            if (e.key === "Escape") setEditingTitle(false);
          }
        }) : h7("span", null, binding ? binding.title : "\u4F1A\u8BDD\u4F34\u4FA3 IM"),
        binding && !editingTitle ? h7(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            style: { padding: "1px 5px", fontSize: 11 },
            title: "\u91CD\u547D\u540D\u6B64 QQ \u4F1A\u8BDD/\u7FA4\u804A\uFF08\u540C\u6B65\u4FEE\u6539 DSH \u4F1A\u8BDD\u6807\u9898\uFF09",
            onClick: () => {
              setTitleDraft(binding.title);
              setEditingTitle(true);
            }
          },
          "\u270F\uFE0F"
        ) : null,
        h7("span", { className: `cim-dot ${state.sseConnected ? "online" : "connecting"}`, title: state.sseConnected ? "SSE \u5B9E\u65F6\u8FDE\u63A5\u4E2D" : "\u91CD\u8FDE\u4E2D" })
      ),
      binding ? h7(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 5 } },
        (() => {
          const pw = passiveWindowLabel(binding);
          return h7("span", { className: `cim-tag ${pw.fresh ? "ok" : "warn"}` }, pw.text);
        })(),
        h7(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled })
          },
          binding.syncEnabled ? "QQ\u540C\u6B65:\u5F00" : "QQ\u540C\u6B65:\u5173"
        ),
        h7(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            title: "\u65B0\u5EFA\u5E72\u51C0\u7684 DSH \u4F1A\u8BDD\u63A5\u7BA1\u6B64 QQ \u9891\u9053\uFF08\u4FDD\u7559 psyche-core \u957F\u671F\u8BB0\u5FC6\uFF09",
            onClick: () => void imStore.resetBinding(binding.bindingKey)
          },
          "\u{1F504} \u91CD\u7F6E\u4F1A\u8BDD"
        )
      ) : null
    ),
    h7(
      "div",
      { className: "cim-subtabs" },
      h7("button", { type: "button", className: `cim-subtab ${subTab === "chat" ? "active" : ""}`, onClick: () => setSubTab("chat") }, "\u6C14\u6CE1\u804A\u5929"),
      h7("button", { type: "button", className: `cim-subtab ${subTab === "psyche" ? "active" : ""}`, onClick: () => setSubTab("psyche") }, "\u60C5\u7EEA\u4E0E Outbox"),
      h7("button", { type: "button", className: `cim-subtab ${subTab === "bind" ? "active" : ""}`, onClick: () => setSubTab("bind") }, binding ? "\u7ED1\u5B9A\u8BBE\u7F6E" : "\u7ED1\u5B9A QQ")
    ),
    subTab === "chat" ? h7(
      React7.Fragment,
      null,
      h7(TimelineBubbleList, { timeline: detail?.timeline ?? [] }),
      sessionId ? h7(ImComposerBar, {
        sessionId,
        binding,
        stickers: state.stickers,
        onSent: () => void imStore.loadSession(sessionId, true)
      }) : null
    ) : subTab === "psyche" ? h7(
      "div",
      { style: { flex: 1, overflowY: "auto", padding: 12 } },
      h7(PsycheStatusCard, { sessionId, detail })
    ) : h7(
      "div",
      { style: { flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10 } },
      h7(
        "div",
        { className: "cim-card" },
        h7("div", { className: "cim-card-title" }, binding ? "\u5F53\u524D\u4F1A\u8BDD QQ \u7ED1\u5B9A\u4FE1\u606F" : "\u5C06\u5F53\u524D\u4F1A\u8BDD\u7ED1\u5B9A\u5230 QQ \u9891\u9053"),
        binding ? h7(
          "div",
          { className: "cim-muted-text" },
          `\u6E20\u9053\uFF1A${binding.platform} \xB7 ${binding.conversationType === "group" ? "\u7FA4\u804A" : "\u79C1\u804A"} \xB7 ChatID: ${binding.chatId} \xB7 \u5B89\u5168 Preset: ${binding.presetId}`
        ) : h7("div", { className: "cim-muted-text" }, "\u624B\u673A QQ \u53D1\u6765\u7684\u7B2C\u4E00\u6761\u6D88\u606F\u4F1A\u81EA\u52A8\u5EFA\u4F1A\u8BDD\u5E76\u7ED1\u5B9A\uFF1B\u4F60\u4E5F\u53EF\u4EE5\u5728\u8FD9\u91CC\u624B\u52A8\u5C06\u5F53\u524D DSH \u4F1A\u8BDD\u5173\u8054\u5230\u6307\u5B9A QQ OpenID\u3002"),
        state.bots.length === 0 ? h7("div", { className: "cim-muted-text", style: { color: "#fbbf24" } }, "\u8BF7\u5148\u5728\u5DE6\u4FA7\u8FB9\u680F\u300C\u4F34\u4FA3 IM\u300D\u5DE5\u4F5C\u53F0\u626B\u7801\u6216\u6DFB\u52A0 QQ \u673A\u5668\u4EBA\u3002") : h7(
          React7.Fragment,
          null,
          h7(
            "select",
            { className: "cim-select", value: bindBotId, onChange: (e) => setBindBotId(e.target.value) },
            state.bots.map((b) => h7("option", { key: b.botId, value: b.botId }, `${b.name} (${b.appId})`))
          ),
          h7(
            "select",
            { className: "cim-select", value: bindType, onChange: (e) => setBindType(e.target.value) },
            h7("option", { value: "direct" }, "\u79C1\u804A (C2C OpenID)"),
            h7("option", { value: "group" }, "\u7FA4\u804A (Group OpenID)")
          ),
          h7("input", {
            className: "cim-input",
            placeholder: "\u76EE\u6807 OpenID",
            value: bindChatId,
            onChange: (e) => setBindChatId(e.target.value)
          }),
          h7("button", { type: "button", className: "cim-btn primary", onClick: () => void handleBind() }, "\u786E\u8BA4\u7ED1\u5B9A")
        ),
        bindMsg ? h7("div", { className: "cim-muted-text", style: { color: "#38bdf8" } }, bindMsg) : null
      )
    )
  );
}
function CompanionImWorkbenchPage() {
  const state = useImStore();
  const [tab, setTab] = React7.useState("im");
  const [selectedSessionId, setSelectedSessionId] = React7.useState("");
  const [editingWbTitle, setEditingWbTitle] = React7.useState(false);
  const [wbTitleDraft, setWbTitleDraft] = React7.useState("");
  React7.useEffect(() => {
    void imStore.refreshBootstrap();
    void imStore.loadPsycheOverview();
  }, []);
  React7.useEffect(() => {
    if (!selectedSessionId && state.bindings.length > 0) {
      setSelectedSessionId(state.bindings[0].sessionId);
    }
  }, [selectedSessionId, state.bindings]);
  React7.useEffect(() => {
    if (selectedSessionId) {
      void imStore.loadSession(selectedSessionId, true);
    }
  }, [selectedSessionId]);
  const activeDetail = selectedSessionId ? state.sessionsById[selectedSessionId] ?? null : null;
  const activeBinding = activeDetail?.binding ?? state.bindings.find((b) => b.sessionId === selectedSessionId) ?? null;
  return h7(
    "div",
    { className: "cim-reset cim-workbench" },
    h7(
      "div",
      { className: "cim-wb-topbar" },
      h7(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 10 } },
        h7(CompanionImIcon, { size: 20 }),
        h7("strong", { style: { fontSize: 15 } }, "\u4F34\u4FA3 IM \xB7 QQ \u5B98\u65B9\u63A5\u5165\u4E0E\u4F1A\u8BDD\u4E2D\u67A2"),
        h7("span", { className: state.bridgeConnected ? "cim-tag ok" : "cim-tag warn" }, state.bridgeConnected ? `psyche-core v${state.bridgeVersion ?? ""}` : "psyche-core \u672A\u6302\u8F7D"),
        h7("span", { className: state.sseConnected ? "cim-tag info" : "cim-tag" }, state.sseConnected ? "\u5B9E\u65F6\u540C\u6B65\u5728\u7EBF" : "\u79BB\u7EBF")
      ),
      h7(
        "div",
        { className: "cim-wb-tabs" },
        h7("button", { type: "button", className: `cim-btn sm ${tab === "im" ? "primary" : ""}`, onClick: () => setTab("im") }, `\u5B9E\u65F6 IM (${state.bindings.length})`),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "bots" ? "primary" : ""}`, onClick: () => setTab("bots") }, `QQ \u626B\u7801\u4E0E\u673A\u5668\u4EBA (${state.bots.length})`),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "assets" ? "primary" : ""}`, onClick: () => setTab("assets") }, "\u8868\u60C5\u5305\u4E0E\u522B\u540D\u5E93"),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "media" ? "primary" : ""}`, onClick: () => setTab("media") }, "\u591A\u6A21\u6001"),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "search" ? "primary" : ""}`, onClick: () => setTab("search") }, "\u8054\u7F51\u641C\u7D22"),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "social" ? "primary" : ""}`, onClick: () => setTab("social") }, "\u793E\u4F1A\u5B66\u4E60"),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "learning" ? "primary" : ""}`, onClick: () => setTab("learning") }, "\u5DE5\u5177\u5B66\u4E60"),
        h7("button", { type: "button", className: `cim-btn sm ${tab === "system" ? "primary" : ""}`, onClick: () => setTab("system") }, "\u5168\u5C40\u8BBE\u7F6E\u4E0E\u5065\u5EB7")
      )
    ),
    tab === "im" ? h7(
      "div",
      { className: "cim-wb-grid" },
      // Left column: Contacts & Groups
      h7(
        "div",
        { className: "cim-wb-col" },
        h7(
          "div",
          { style: { padding: "10px 12px", fontSize: 12, fontWeight: 600, borderBottom: "1px solid rgba(130,145,175,0.16)", display: "flex", justifyContent: "space-between" } },
          h7("span", null, "\u4F1A\u8BDD\u4E0E\u9891\u9053\u5217\u8868"),
          h7("button", { type: "button", className: "cim-btn sm", onClick: () => void imStore.refreshBootstrap() }, "\u5237\u65B0")
        ),
        state.bindings.length === 0 ? h7(
          "div",
          { style: { padding: 14, display: "flex", flexDirection: "column", gap: 10 } },
          h7("div", { className: "cim-muted-text" }, "\u6682\u65E0 QQ \u4F1A\u8BDD\u3002\u5B8C\u6210\u300CQQ \u626B\u7801\u63A5\u5165\u300D\u540E\uFF0C\u79C1\u804A\u6216\u7FA4\u91CC @\u673A\u5668\u4EBA \u5373\u53EF\u81EA\u52A8\u51FA\u73B0\uFF1B\u4E5F\u53EF\u4EE5\u5148\u6253\u5F00\u4EFB\u610F DSH \u4F1A\u8BDD\u7A97\u53E3\u7684\u53F3\u4FA7\u300C\u4F34\u4FA3 IM\u300D\u680F\u4F53\u9A8C\uFF01"),
          h7("button", { type: "button", className: "cim-btn primary", onClick: () => setTab("bots") }, "\u524D\u5F80 QQ \u626B\u7801\u63A5\u5165")
        ) : state.bindings.map(
          (b) => h7(
            "div",
            {
              key: b.bindingKey,
              className: `cim-contact-item ${b.sessionId === selectedSessionId ? "active" : ""}`,
              onClick: () => setSelectedSessionId(b.sessionId)
            },
            h7("div", { className: "cim-avatar" }, b.conversationType === "group" ? "\u7FA4" : "Q"),
            h7(
              "div",
              { style: { flex: 1, minWidth: 0 } },
              h7("div", { style: { fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, b.title),
              h7(
                "div",
                { className: "cim-muted-text", style: { display: "flex", gap: 5, marginTop: 2 } },
                h7("span", null, b.syncEnabled ? "\u540C\u6B65\u4E2D" : "\u4EC5\u672C\u5730"),
                b.dryRun ? h7("span", { style: { color: "#fbbf24" } }, "\u8BD5\u8FD0\u884C") : null
              )
            )
          )
        )
      ),
      // Center column: Live bubble chat + composer
      h7(
        "div",
        { className: "cim-wb-col", style: { overflow: "hidden" } },
        h7(
          "div",
          { className: "cim-pane-header" },
          h7(
            "div",
            { className: "cim-pane-title" },
            editingWbTitle && activeBinding ? h7("input", {
              className: "cim-input",
              style: { padding: "2px 7px", fontSize: 12.5, width: 200 },
              value: wbTitleDraft,
              autoFocus: true,
              onChange: (e) => setWbTitleDraft(e.target.value),
              onBlur: () => {
                if (wbTitleDraft.trim()) {
                  void imStore.updateBinding(activeBinding.bindingKey, { title: wbTitleDraft.trim() });
                }
                setEditingWbTitle(false);
              },
              onKeyDown: (e) => {
                if (e.key === "Enter" && wbTitleDraft.trim()) {
                  void imStore.updateBinding(activeBinding.bindingKey, { title: wbTitleDraft.trim() });
                  setEditingWbTitle(false);
                }
                if (e.key === "Escape") setEditingWbTitle(false);
              }
            }) : h7("span", null, activeBinding ? `${activeBinding.title} (${activeBinding.presetId})` : "\u8BF7\u9009\u62E9\u5DE6\u4FA7\u4F1A\u8BDD"),
            activeBinding && !editingWbTitle ? h7(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                style: { padding: "1px 6px", fontSize: 11 },
                title: "\u91CD\u547D\u540D\u7FA4\u804A/\u4F1A\u8BDD",
                onClick: () => {
                  setWbTitleDraft(activeBinding.title);
                  setEditingWbTitle(true);
                }
              },
              "\u270F\uFE0F \u6539\u540D"
            ) : null
          ),
          activeBinding ? h7(
            "div",
            { style: { display: "flex", gap: 6, alignItems: "center" } },
            (() => {
              const pw = passiveWindowLabel(activeBinding);
              return h7("span", { className: `cim-tag ${pw.fresh ? "ok" : "warn"}` }, pw.text);
            })(),
            h7(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { syncEnabled: !activeBinding.syncEnabled })
              },
              activeBinding.syncEnabled ? "\u6682\u505C QQ \u540C\u6B65" : "\u5F00\u542F QQ \u540C\u6B65"
            ),
            activeBinding.platform === "qq_official" && (activeBinding.conversationType === "group" || activeBinding.presetId === state.presets.owner) ? h7("button", {
              type: "button",
              className: "cim-btn sm",
              title: "\u641C\u7D22\u884C\u4E3A\u7531\u300C\u8054\u7F51\u641C\u7D22\u300D\u548C DSH \u966A\u4F34\u5DE5\u5177\u6743\u9650\u5171\u540C\u63A7\u5236\u3002\u5173\u952E\u8BCD\u4F1A\u4EA4\u7ED9 DSH \u641C\u7D22\u670D\u52A1\uFF0C\u53EF\u80FD\u4EA7\u751F\u8D39\u7528\u3002",
              "aria-pressed": !!activeBinding.searchEnabled,
              onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { searchEnabled: !activeBinding.searchEnabled })
            }, activeBinding.searchEnabled ? "\u5173\u95ED\u8054\u7F51\u641C\u7D22" : "\u5F00\u542F\u8054\u7F51\u641C\u7D22") : null,
            h7(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { dryRun: !activeBinding.dryRun })
              },
              activeBinding.dryRun ? "\u9000\u51FA\u8BD5\u8FD0\u884C" : "\u5207\u6362\u8BD5\u8FD0\u884C"
            ),
            h7(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                title: "\u65B0\u5EFA\u5E72\u51C0\u7684 DSH \u4F1A\u8BDD\u63A5\u7BA1\u6B64 QQ \u9891\u9053\uFF08\u4FDD\u7559 psyche-core \u957F\u671F\u8BB0\u5FC6\uFF09",
                onClick: () => void imStore.resetBinding(activeBinding.bindingKey).then((next) => {
                  if (next?.sessionId) setSelectedSessionId(next.sessionId);
                })
              },
              "\u{1F504} \u91CD\u7F6E\u4F1A\u8BDD"
            )
          ) : null
        ),
        h7(TimelineBubbleList, { timeline: activeDetail?.timeline ?? [] }),
        selectedSessionId ? h7(ImComposerBar, {
          sessionId: selectedSessionId,
          binding: activeBinding,
          stickers: state.stickers,
          onSent: () => void imStore.loadSession(selectedSessionId, true)
        }) : null
      ),
      // Right column: Live psyche-core inspector + Outbox
      h7(
        "div",
        { className: "cim-wb-col cim-inspector", style: { padding: 12 } },
        h7(PsycheStatusCard, { sessionId: selectedSessionId, detail: activeDetail })
      )
    ) : tab === "bots" ? h7("div", { className: "cim-scroll-page" }, h7(QrAndBotPanel, { bots: state.bots, qrSession: state.qrSession })) : tab === "search" ? h7("div", { className: "cim-scroll-page" }, h7(SearchPanel, { dryRun: state.settings.globalDryRun })) : tab === "learning" ? h7("div", { className: "cim-scroll-page" }, h7(LearningPanel)) : tab === "social" ? h7("div", { className: "cim-scroll-page" }, h7(SocialPanel)) : tab === "media" ? h7("div", { className: "cim-scroll-page" }, h7(MultimodalPanel, { bindings: state.bindings, dryRun: state.settings.globalDryRun })) : tab === "assets" ? h7("div", { className: "cim-scroll-page" }, h7(AliasesAndStickersPanel, { aliases: state.aliases, stickers: state.stickers })) : h7(
      "div",
      { className: "cim-scroll-page" },
      h7(
        "div",
        { className: "cim-card" },
        h7("div", { className: "cim-card-title" }, "\u5168\u5C40\u603B\u5F00\u5173\u4E0E\u5B89\u5168\u9694\u79BB\u7B56\u7565"),
        h7(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 10, fontSize: 13 } },
          h7(
            "label",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h7("input", {
              type: "checkbox",
              checked: state.settings.globalEnabled,
              onChange: (e) => void imStore.updateSettings({ globalEnabled: Boolean(e.target.checked) })
            }),
            "\u542F\u7528\u4F34\u4FA3 IM \u6D88\u606F\u7F51\u5173\u603B\u5F00\u5173"
          ),
          h7(
            "label",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h7("input", {
              type: "checkbox",
              checked: state.settings.globalDryRun,
              onChange: (e) => void imStore.updateSettings({ globalDryRun: Boolean(e.target.checked) })
            }),
            "\u5168\u5C40\u8BD5\u8FD0\u884C\u6A21\u5F0F\uFF08\u4EC5\u5728\u524D\u7AEF IM \u6F14\u7EC3\uFF0C\u4E0D\u5B9E\u9645\u5411\u5916\u7F51 QQ \u53D1\u9001\u6D88\u606F\uFF09"
          ),
          h7(
            "label",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h7("input", {
              type: "checkbox",
              checked: state.settings.defaultSyncDshToQq,
              onChange: (e) => void imStore.updateSettings({ defaultSyncDshToQq: Boolean(e.target.checked) })
            }),
            "\u65B0\u7ED1\u5B9A\u4F1A\u8BDD\u9ED8\u8BA4\u5F00\u542F\u300CDSH \u7A97\u53E3 \u21C4 QQ \u53CC\u5411\u540C\u6B65\u300D"
          ),
          h7(
            "div",
            { className: "cim-muted-text" },
            `\u53CC\u8F68\u5B89\u5168\u9694\u79BB Preset\uFF1A\u4E3B\u4EBA\u79C1\u804A \u2192 ${state.presets.owner}\uFF08\u5B8C\u6574\u672C\u673A\u5DE5\u5177\uFF09 \uFF5C \u7FA4\u804A\u4E0E\u975E\u4E3B\u4EBA\u79C1\u804A \u2192 ${state.presets.social}\uFF08\u96F6 Shell / \u96F6\u6587\u4EF6\u7CFB\u7EDF\u5DE5\u5177\uFF09`
          )
        )
      ),
      h7(
        "div",
        { className: "cim-card" },
        h7(
          "div",
          { className: "cim-card-title" },
          "psyche-core \u540C\u6E90\u5065\u5EB7\u5FEB\u7167 (/api/companion/overview)",
          h7("button", { type: "button", className: "cim-btn sm", onClick: () => void imStore.loadPsycheOverview() }, "\u5237\u65B0")
        ),
        state.psycheOverview ? h7(
          "pre",
          {
            style: {
              margin: 0,
              padding: 10,
              borderRadius: 8,
              background: "rgba(15, 23, 42, 0.35)",
              fontSize: 11.5,
              overflowX: "auto",
              maxHeight: 260
            }
          },
          JSON.stringify(
            {
              roleId: state.psycheOverview.roleId,
              sessions: state.psycheOverview.sessions?.length ?? 0,
              sidecar: state.psycheOverview.sidecar,
              experiment: state.psycheOverview.experiment?.guardrailMode
            },
            null,
            2
          )
        ) : h7("div", { className: "cim-muted-text" }, "\u540C\u6E90 /api/companion/overview \u6682\u65E0\u54CD\u5E94\u6216\u5C1A\u672A\u542F\u7528 dsh-companion-lab\u3002")
      )
    )
  );
}
function apply(ctx) {
  const slots2 = safeGetClientService(ctx, "slots");
  if (!slots2) return;
  const stopStyles = installCompanionImStyles();
  const SessionHeaderImActions = makeSessionHeaderActions(ctx);
  const SessionInputImDock = makeSessionInputDock(ctx);
  const registerAll = () => {
    const cleanups = [stopStyles];
    const addCleanup = (fn) => {
      if (typeof fn === "function") cleanups.push(fn);
    };
    addCleanup(
      slots2.inject?.(
        "sidebar.session.row.leading",
        () => slots2.register(
          { name: "sidebar.session.row.leading", id: "dsh-companion-im-row-badge", order: 5 },
          SessionRowQqBadge
        )
      )
    );
    addCleanup(
      slots2.inject?.(
        "conversation.session.header.actions",
        () => slots2.register(
          { name: "conversation.session.header.actions", id: "dsh-companion-im-header", order: 20 },
          SessionHeaderImActions
        )
      )
    );
    addCleanup(
      slots2.inject?.(
        "conversation.chat.turnTail",
        () => slots2.register(
          {
            name: "conversation.chat.turnTail",
            id: "dsh-companion-im-turn-tail",
            order: 12,
            select: (p) => p
          },
          TurnTailDeliveryReceipt
        )
      )
    );
    addCleanup(
      slots2.inject?.(
        "conversation.input.dock",
        () => slots2.register(
          { name: "conversation.input.dock", id: "dsh-companion-im-input-dock", order: 10 },
          SessionInputImDock
        )
      )
    );
    const registerRightTab = (tabsService) => {
      if (!tabsService || typeof tabsService.register !== "function") return;
      try {
        addCleanup(
          tabsService.register({
            id: RIGHT_TAB_ID,
            kind: RIGHT_TAB_KIND,
            priority: "extension",
            keepMounted: true,
            title: () => "\u4F34\u4FA3 IM",
            guide: {
              order: 15,
              title: () => "\u4F34\u4FA3 IM \xB7 QQ",
              description: () => "\u4F1A\u8BDD\u5185\u5B9E\u65F6\u6C14\u6CE1\u804A\u5929\u3001QQ \u540C\u6B65\u4E0E\u60C5\u7EEA\u8BB0\u5FC6/\u4E3B\u52A8\u642D\u8BDD\u72B6\u6001"
            }
          })
        );
      } catch {
      }
    };
    const existingTabs = safeGetClientService(ctx, "sidebarRightTabs");
    if (existingTabs) {
      registerRightTab(existingTabs);
    } else if (typeof ctx.inject === "function") {
      ctx.inject(["sidebarRightTabs"], (subCtx) => {
        registerRightTab(safeGetClientService(subCtx, "sidebarRightTabs"));
      });
    }
    addCleanup(
      slots2.inject?.(
        "sidebar.right.pane.tab",
        () => slots2.register(
          { name: "sidebar.right.pane.tab", key: RIGHT_TAB_ID },
          SessionImRightPane
        )
      )
    );
    addCleanup(
      slots2.inject?.(
        "main",
        () => slots2.register({ name: "main", key: PANEL_ID }, CompanionImWorkbenchPage)
      )
    );
    addCleanup(
      slots2.inject?.(
        "sidebar.panellist",
        () => slots2.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 24,
            label: () => "\u4F34\u4FA3 IM"
          },
          CompanionImIcon
        )
      )
    );
    return () => {
      for (const stop of cleanups) {
        try {
          stop();
        } catch {
        }
      }
      imStore.stop();
    };
  };
  if (typeof ctx.effect === "function") {
    ctx.effect(registerAll, "dsh-companion-im client slots");
  } else {
    registerAll();
  }
}

    return module.exports;
  }
});
