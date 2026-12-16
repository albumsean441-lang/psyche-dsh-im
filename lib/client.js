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
var React2 = __toESM(require("react"), 1);

// src/client/components.ts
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
    return { ok: Boolean(res?.ok), error: res?.error };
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

// src/client/components.ts
var h = React.createElement;
function useImStore() {
  return React.useSyncExternalStore(
    imStore.subscribe,
    imStore.getSnapshot,
    imStore.getSnapshot
  );
}
function CompanionImIcon(props) {
  const size = props.size ?? 18;
  return h(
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
    h("path", {
      d: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
    }),
    h("circle", { cx: "9.5", cy: "11.5", r: "0.9", fill: "currentColor" }),
    h("circle", { cx: "14.5", cy: "11.5", r: "0.9", fill: "currentColor" })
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
    return h("span", { className: "cim-tag purple" }, "\u4E3B\u52A8\u642D\u8BDD");
  }
  if (entry.status === "skipped") {
    return h("span", { className: "cim-tag" }, `\u5DF2\u9759\u9ED8(${entry.skipReason ?? "\u95E8\u63A7"})`);
  }
  if (entry.status === "interrupted") {
    return h("span", { className: "cim-tag warn" }, "\u63D2\u8BDD\u622A\u65AD");
  }
  if (entry.status === "dry_run") {
    return h("span", { className: "cim-tag info" }, "\u8BD5\u8FD0\u884C");
  }
  if (entry.status === "failed") {
    return h("span", { className: "cim-tag err", title: entry.errorText ?? "" }, "\u53D1\u9001\u5931\u8D25");
  }
  if (entry.status === "pending") {
    return h("span", { className: "cim-tag info" }, "\u5206\u6761\u53D1\u9001\u4E2D\u2026");
  }
  if (entry.source === "dsh_web") {
    return h("span", { className: "cim-tag" }, "DSH");
  }
  return null;
}
function TimelineBubbleList(props) {
  const endRef = React.useRef(null);
  React.useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [props.timeline.length]);
  if (!props.timeline.length) {
    return h(
      "div",
      { className: "cim-chat-stream", style: { justifyContent: "center", alignItems: "center", opacity: 0.72 } },
      h("div", { style: { textAlign: "center", maxWidth: 260, fontSize: 12.5 } }, props.emptyHint ?? "\u8FD8\u6CA1\u6709\u6D88\u606F\u8BB0\u5F55\u3002\u5728\u4E0B\u65B9\u53D1\u9001\u6D88\u606F\u6216\u7B49\u5F85 QQ \u5165\u7AD9\u5373\u53EF\u5B9E\u65F6\u770B\u5230\u6C14\u6CE1\u6D41\u3002")
    );
  }
  return h(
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
      return h(
        "div",
        { key: entry.id, className: rowCls },
        h("div", { className: "cim-avatar", title: entry.senderName }, avatarChar),
        h(
          "div",
          { className: "cim-msg-col" },
          h(
            "div",
            { className: "cim-msg-meta" },
            h("span", { title: entry.senderNameSource ? {
              manual: "\u624B\u52A8\u522B\u540D",
              self: "\u672C\u4EBA\u6307\u5B9A\u7684\u79F0\u547C",
              card: "\u672C\u7FA4\u540D\u7247",
              peers: "\u672C\u7FA4\u591A\u4F4D\u6210\u5458\u7684\u5171\u540C\u79F0\u547C",
              account: "\u8D26\u53F7\u6635\u79F0",
              fallback: "\u672A\u6536\u5230\u6635\u79F0"
            }[entry.senderNameSource] + (entry.groupCardPresent ? " \xB7 \u672C\u6761\u6536\u5230 QQ \u7FA4\u540D\u7247" : "") : void 0 }, entry.senderName),
            h("span", null, formatTime(entry.createdAt)),
            entry.moodDesc ? h("span", { className: "cim-tag" }, entry.moodDesc) : null,
            statusBadge(entry)
          ),
          entry.bubbles.map((b, idx) => {
            if (b.kind === "image" || b.kind === "sticker") {
              return h(
                "div",
                { key: idx, className: "cim-bubble", style: { padding: 6 } },
                b.assetUrl ? h("img", {
                  className: "cim-bubble-img",
                  src: b.assetUrl,
                  alt: b.tag ?? b.text ?? "\u56FE\u7247"
                }) : h("span", null, b.kind === "sticker" ? `[\u8868\u60C5:${b.tag ?? ""}]` : "[\u56FE\u7247]"),
                b.tag ? h("div", { className: "cim-muted-text", style: { marginTop: 3 } }, `#${b.tag}`) : null
              );
            }
            if (b.kind === "voice") {
              return h(
                "div",
                { key: idx, className: "cim-bubble cim-bubble-voice" },
                h("span", null, "\u{1F399}\uFE0F"),
                b.assetUrl ? h("audio", { controls: true, src: b.assetUrl, style: { height: 28, maxWidth: 180 } }) : h("span", null, b.text || "[\u8BED\u97F3\u6D88\u606F]")
              );
            }
            if (b.kind === "file") {
              return h(
                "div",
                { key: idx, className: "cim-bubble" },
                b.assetUrl ? h("a", { href: b.assetUrl, target: "_blank", rel: "noreferrer", style: { color: "#38bdf8" } }, `\u{1F4CE} ${b.fileName ?? "\u6587\u4EF6"}`) : `\u{1F4CE} ${b.fileName ?? "\u6587\u4EF6"}`
              );
            }
            return h(
              "div",
              {
                key: idx,
                className: "cim-bubble",
                style: b.delivered === false ? { opacity: 0.65 } : void 0
              },
              b.text ?? ""
            );
          }),
          entry.errorText ? h("div", { style: { fontSize: 11, color: "#f87171" } }, `\u9519\u8BEF\uFF1A${entry.errorText}`) : null
        )
      );
    }),
    h("div", { ref: endRef })
  );
}
function ImComposerBar(props) {
  const [text, setText] = React.useState("");
  const [mode, setMode] = React.useState("to_agent");
  const [deliverToQq, setDeliverToQq] = React.useState(Boolean(props.binding?.syncEnabled));
  const [showStickers, setShowStickers] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [notice, setNotice] = React.useState(null);
  const fileInputRef = React.useRef(null);
  React.useEffect(() => {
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
  return h(
    "div",
    { className: "cim-composer" },
    showStickers ? h(
      "div",
      { className: "cim-card", style: { padding: 8, maxHeight: 150, overflowY: "auto" } },
      props.stickers.length === 0 ? h("div", { className: "cim-muted-text" }, "\u8868\u60C5\u5E93\u4E3A\u7A7A\uFF0C\u8BF7\u5728\u300C\u4F34\u4FA3 IM \u5DE5\u4F5C\u53F0 \u2192 \u8868\u60C5\u5305\u5E93\u300D\u4E0A\u4F20\u5E38\u7528\u8868\u60C5\u3002") : h(
        "div",
        { className: "cim-sticker-grid" },
        props.stickers.map(
          (stk) => h(
            "button",
            {
              key: stk.stickerId,
              type: "button",
              className: "cim-sticker-tile",
              onClick: () => void doSend({ stickerId: stk.stickerId }),
              title: `\u53D1\u9001\u8868\u60C5 #${stk.tag}`
            },
            h("img", { src: stk.assetUrl, alt: stk.tag }),
            h("span", { style: { fontSize: 10.5 } }, stk.tag)
          )
        )
      )
    ) : null,
    h(
      "div",
      { className: "cim-composer-tools" },
      h(
        "div",
        { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" } },
        h(
          "select",
          {
            className: "cim-select",
            value: mode,
            onChange: (e) => setMode(e.target.value),
            style: { padding: "3px 7px", fontSize: 11.5 }
          },
          h("option", { value: "to_agent" }, "\u53D1\u7ED9 AI (\u8054\u52A8\u5BF9\u8BDD)"),
          props.binding ? h("option", { value: "direct_qq" }, "\u4EBA\u5DE5\u76F4\u53D1 QQ") : null,
          h("option", { value: "simulate_inbound" }, "\u6A21\u62DF QQ \u5165\u7AD9\u6D4B\u8BD5")
        ),
        props.binding && mode === "to_agent" ? h(
          "label",
          { style: { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, cursor: "pointer" } },
          h("input", {
            type: "checkbox",
            checked: deliverToQq,
            onChange: (e) => setDeliverToQq(Boolean(e.target.checked))
          }),
          "AI \u56DE\u590D\u540C\u6B65\u5230 QQ"
        ) : null
      ),
      h(
        "div",
        { style: { display: "flex", gap: 5 } },
        h(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => setShowStickers((v) => !v)
          },
          "\u{1F60A} \u8868\u60C5"
        ),
        h(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => fileInputRef.current?.click()
          },
          "\u{1F5BC}\uFE0F \u53D1\u56FE"
        ),
        h("input", {
          ref: fileInputRef,
          type: "file",
          accept: "image/*",
          style: { display: "none" },
          onChange: handleImagePick
        })
      )
    ),
    h(
      "div",
      { className: "cim-composer-row" },
      h("textarea", {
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
      h(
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
    notice ? h("div", { className: "cim-muted-text", style: { color: "#fbbf24" } }, notice) : null
  );
}
function GroupTrialPanel({ sessionId }) {
  const [layer, setLayer] = React.useState("audience");
  const [view, setView] = React.useState(null);
  const [draft, setDraft] = React.useState({});
  const [hours, setHours] = React.useState(1);
  const [adaptive, setAdaptive] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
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
        revision: view?.revision
      });
      setView(result);
      if (action !== "preview") {
        setAdaptive(false);
        setDraft(Object.fromEntries(Object.entries(result.effective).map(([k, v]) => [k, String(v)])));
      }
      if (action === "apply") setMessage("\u5DF2\u751F\u6548\uFF0C\u5230\u671F\u81EA\u52A8\u6062\u590D\u7EE7\u627F\u3002");
      if (action === "rollback") setMessage("\u5DF2\u64A4\u9500\uFF0C\u5F53\u524D\u89C4\u5219\u5DF2\u5237\u65B0\u3002");
    } catch (err) {
      reset();
      setMessage(err instanceof Error ? err.message : "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0");
    } finally {
      setBusy(false);
    }
  };
  const button = (label, action, primary = false) => h("button", {
    type: "button",
    className: "cim-btn sm" + (primary ? " primary" : ""),
    disabled: busy,
    onClick: () => void submit(action)
  }, label);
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
  return h(
    "div",
    { className: "cim-card", style: { display: "grid", gap: 9, fontSize: 12, lineHeight: 1.6 } },
    h("div", { className: "cim-card-title" }, "\u7FA4\u804A\u63D2\u8BDD\u89C4\u5219", button(view ? "\u5237\u65B0" : "\u67E5\u770B\u4E0E\u8BD5\u8C03", "inspect")),
    message && h("div", { role: "status" }, message),
    view && h(
      React.Fragment,
      null,
      h(
        "div",
        null,
        "\u751F\u6548\u6765\u6E90 \xB7 " + (sources[view.source] ?? view.source),
        h("div", null, `\u9608\u503C ${view.effective.threshold}\u3000\u5DF2\u7528 ${view.used}/${view.effective.daily} \u6B21\u3000\u95F4\u9694 ${view.effective.interval} \u79D2`)
      ),
      h(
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
        h("option", { value: "audience" }, "\u6574\u4E2A\u7FA4\u804A"),
        h("option", { value: "session" }, "\u4EC5\u6B64\u4F1A\u8BDD")
      ),
      h(
        "div",
        { className: "cim-muted-text" },
        `Core \u6700\u8FD1 100 \u6B21\u8DF3\u8FC7\u4E2D\uFF0C\u51B3\u7B56 ${view.skips.decision}\uFF0C\u989D\u5EA6 ${view.skips.daily}\uFF0C\u95F4\u9694 ${view.skips.interval}\uFF0C\u5176\u4ED6 ${view.skips.other}\u3002\u6BCF\u65E5\u989D\u5EA6\u6309\u7FA4\u5171\u4EAB\uFF0CUTC \u96F6\u70B9\u91CD\u7F6E\u3002`
      ),
      view.suggested > 0 && h("div", null, view.adjustment > 0 ? "\u8D1F\u53CD\u9988\u8F83\u591A\uFF0C\u5DF2\u4E34\u65F6\u63D0\u9AD8\u9608\u503C 0.05\u3002" : "\u8D1F\u53CD\u9988\u8F83\u591A\uFF0C\u5EFA\u8BAE\u8BD5\u7740\u5C06\u9608\u503C\u63D0\u9AD8 0.05\u3002"),
      view.until ? h(
        React.Fragment,
        null,
        h("div", null, "\u8BD5\u9A8C\u5230\u671F\u65F6\u95F4 " + new Date(view.until).toLocaleString()),
        view.shadowed && h("div", null, "\u6B64\u4F1A\u8BDD\u7684\u89C4\u5219\u4F18\u5148\u4E8E\u7FA4\u804A\u8BD5\u9A8C\u3002"),
        button("\u64A4\u9500\u672C\u5C42\u8BD5\u9A8C", "rollback")
      ) : view.shadowed ? h("div", null, "\u5F53\u524D\u4F1A\u8BDD\u5DF2\u6709\u4F18\u5148\u8BD5\u9A8C\uFF0C\u8BF7\u5207\u5230\u300C\u4EC5\u6B64\u4F1A\u8BDD\u300D\u67E5\u770B\u3002") : h(
        React.Fragment,
        null,
        ...[["threshold", "\u63D2\u8BDD\u9608\u503C", 0, 1, 0.05], ["daily", "\u6BCF\u65E5\u4E0A\u9650", 1, 200, 1], ["interval", "\u6700\u77ED\u95F4\u9694\uFF08\u79D2\uFF09", 1, 3600, 1]].map(([key, label, min, max, step]) => h(
          "label",
          { key, style: { display: "grid", gridTemplateColumns: "1fr 86px", alignItems: "center" } },
          label,
          h("input", {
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
        h(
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
          ...[1, 6, 24].map((n) => h("option", { key: n, value: n }, n + " \u5C0F\u65F6\u540E\u6062\u590D"))
        ),
        view.autoAvailable && h("label", null, h("input", {
          type: "checkbox",
          checked: adaptive,
          disabled: busy,
          onChange: (e) => {
            reset();
            setAdaptive(e.target.checked);
          }
        }), "\u8D1F\u53CD\u9988\u8F83\u591A\u65F6\u5141\u8BB8\u9608\u503C\u4E0A\u8C03\u6700\u591A 0.05"),
        view.token ? h(
          React.Fragment,
          null,
          h(
            "div",
            { role: "status" },
            `${layer === "session" ? "\u6B64\u4F1A\u8BDD" : "\u672C\u7FA4"}\u8BD5\u7528 ${hours} \u5C0F\u65F6\u3002\u4ECA\u65E5\u5269\u4F59\u989D\u5EA6 ${view.remaining} \u6B21\u3002\u8FC7\u53BB ${view.scored} \u6B21\u6709\u8BC4\u5206\u7684\u8DF3\u8FC7\u4E2D\uFF0C${view.crossed} \u6B21\u53EF\u8DE8\u8FC7\u65B0\u9608\u503C\u3002\u5B9E\u9645\u53D1\u9001\u4ECD\u53D7\u5176\u4ED6\u89C4\u5219\u9650\u5236\u3002`
          ),
          button("\u786E\u8BA4\u9650\u65F6\u8BD5\u7528", "apply", true)
        ) : button("\u9884\u89C8\u5F71\u54CD", "preview")
      )
    )
  );
}
function PsycheStatusCard(props) {
  const snap = props.detail?.companionSnapshot;
  const [outboxText, setOutboxText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  if (!props.detail?.bridgeConnected || !snap) {
    return h(
      "div",
      { className: "cim-card" },
      h("div", { className: "cim-card-title" }, "psyche-core \u72B6\u6001", h("span", { className: "cim-tag warn" }, "\u5F85\u8FDE\u63A5")),
      h(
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
  return h(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: 10 } },
    props.detail.binding?.conversationType === "group" && h(GroupTrialPanel, { key: props.sessionId, sessionId: props.sessionId }),
    h(
      "div",
      { className: "cim-card" },
      h(
        "div",
        { className: "cim-card-title" },
        h("span", null, `\u751F\u547D\u6001 \xB7 ${snap.roleName ?? snap.roleId}`),
        h(
          "span",
          { className: life.sleepState === "awake" ? "cim-tag ok" : "cim-tag purple" },
          life.sleepState === "awake" ? "\u6E05\u9192" : life.sleepState === "sleeping" ? "\u7761\u7720\u4E2D" : "\u6D45\u9192"
        )
      ),
      h(
        "div",
        { style: { display: "flex", justifyContent: "space-between", fontSize: 12 } },
        h("span", null, `\u5FC3\u60C5\uFF1A${life.moodDesc ?? "\u5E73\u9759"}`),
        h("span", null, `\u7CBE\u529B ${energyPct}%`)
      ),
      h("div", { className: "cim-meter" }, h("div", { className: "cim-meter-fill", style: { width: `${energyPct}%` } })),
      h(
        "div",
        { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 11.5 } },
        h("span", { className: "cim-muted-text" }, `\u559C ${Number(life.joy ?? 0).toFixed(2)} / \u6012 ${Number(life.anger ?? 0).toFixed(2)}`),
        h("span", { className: "cim-muted-text" }, `\u54C0 ${Number(life.sorrow ?? 0).toFixed(2)} / \u60E7 ${Number(life.fear ?? 0).toFixed(2)}`),
        h("span", { className: "cim-muted-text" }, `\u5173\u7CFB\uFF1A${rel.roleRelation ?? "\u672A\u9501\u5B9A"}`),
        h("span", { className: "cim-muted-text" }, `\u79F0\u547C\uFF1A${rel.preferredAddress ?? "\u9ED8\u8BA4"}`)
      ),
      lastCue ? h(
        "div",
        { style: { display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" } },
        h("span", { className: "cim-muted-text" }, `\u4E0A\u8F6E\u8BB0\u5FC6 Cue (#${lastCue.turnNo}):`),
        lastCue.cueHandles?.length ? lastCue.cueHandles.slice(0, 4).map(
          (ch, i) => h("span", { key: i, className: "cim-tag info" }, ch)
        ) : h("span", { className: "cim-tag" }, lastCue.l3Emitted ? "\u5DF2\u6CE8\u5165 L3" : "\u65E0\u989D\u5916\u6CE8\u5165")
      ) : null
    ),
    h(
      "div",
      { className: "cim-card" },
      h(
        "div",
        { className: "cim-card-title" },
        h("span", null, `\u4E3B\u52A8\u642D\u8BDD Outbox (${pendingOutbox.length})`),
        h(
          "button",
          { type: "button", className: "cim-btn sm", onClick: () => void imStore.flushOutbox(props.sessionId) },
          "\u7ACB\u5373\u5237\u65B0\u6295\u9012"
        )
      ),
      pendingOutbox.length > 0 ? pendingOutbox.map(
        (item) => h(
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
          h("span", { style: { flex: 1, overflow: "hidden", textOverflow: "ellipsis" } }, item.text),
          h(
            "button",
            {
              type: "button",
              className: "cim-btn sm danger",
              onClick: () => void imStore.withdrawOutbox(item.messageId, props.sessionId)
            },
            "\u64A4\u56DE"
          )
        )
      ) : h("div", { className: "cim-muted-text" }, "\u6682\u65E0\u5F85\u6295\u9012\u7684\u4E3B\u52A8\u642D\u8BDD\u6D88\u606F\u3002"),
      h(
        "div",
        { style: { display: "flex", gap: 6 } },
        h("input", {
          className: "cim-input",
          style: { flex: 1 },
          placeholder: "\u6D4B\u8BD5\u7ACB\u5373\u5165\u961F\u5E76\u6295\u9012\u4E00\u6761\u4E3B\u52A8\u642D\u8BDD\u2026",
          value: outboxText,
          onChange: (e) => setOutboxText(e.target.value)
        }),
        h(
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
  const [name2, setName] = React.useState("QQ \u5B98\u65B9\u4F34\u4FA3\u673A\u5668\u4EBA");
  const [appId, setAppId] = React.useState("");
  const [appSecret, setAppSecret] = React.useState("");
  const [ownerOpenid, setOwnerOpenid] = React.useState("");
  const [groupPolicy, setGroupPolicy] = React.useState("allow_interject");
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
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
  return h(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: 16 } },
    h(
      "div",
      { className: "cim-card" },
      h(
        "div",
        { className: "cim-card-title" },
        h("span", null, "\u65B9\u5F0F\u4E00\uFF1A\u624B\u673A QQ \u626B\u7801\u4E00\u952E\u521B\u5EFA\u5E76\u63A5\u5165\u817E\u8BAF\u5B98\u65B9\u673A\u5668\u4EBA\uFF08\u63A8\u8350\uFF09"),
        h("span", { className: "cim-tag ok" }, "\u514D\u516C\u7F51 IP \xB7 WebSocket")
      ),
      h(
        "div",
        { className: "cim-muted-text" },
        "\u4F7F\u7528\u5B98\u65B9 @tencent-connect/qqbot-connector \u534F\u8BAE\uFF1A\u624B\u673A QQ \u626B\u7801\u786E\u8BA4\u540E\u81EA\u52A8\u83B7\u53D6 AppID \u4E0E AppSecret\uFF0C\u76F4\u63A5\u542F\u52A8\u5B98\u65B9 WebSocket \u957F\u8FDE\u63A5\uFF0C\u65E0\u9700\u57DF\u540D\u3001\u65E0\u9700 HTTPS \u8BC1\u4E66\u3002"
      ),
      h(
        "div",
        { className: "cim-qr-box" },
        qr && qr.qrDataUrl && (qr.status === "waiting_scan" || qr.status === "scanned") ? h("img", { src: qr.qrDataUrl, alt: "\u624B\u673A QQ \u626B\u7801\u63A5\u5165\u673A\u5668\u4EBA" }) : null,
        h(
          "div",
          { style: { fontSize: 12.5, fontWeight: 500 } },
          !qr ? "\u70B9\u51FB\u4E0B\u65B9\u6309\u94AE\u751F\u6210\u4E13\u5C5E\u7ED1\u5B9A\u4E8C\u7EF4\u7801" : qr.status === "starting" ? "\u6B63\u5728\u5411\u817E\u8BAF\u5F00\u653E\u5E73\u53F0\u7533\u8BF7\u4E8C\u7EF4\u7801\u2026" : qr.status === "waiting_scan" ? "\u8BF7\u7528\u624B\u673A QQ \u626B\u63CF\u4E0A\u65B9\u4E8C\u7EF4\u7801\u5B8C\u6210\u521B\u5EFA/\u6388\u6743" : qr.status === "scanned" ? "\u5DF2\u626B\u7801\uFF0C\u8BF7\u5728\u624B\u673A QQ \u4E0A\u70B9\u51FB\u786E\u8BA4\u2026" : qr.status === "success" ? `\u63A5\u5165\u6210\u529F\uFF01AppID: ${qr.appId ?? ""}\uFF0C\u5DF2\u81EA\u52A8\u542F\u52A8\u8FDE\u63A5` : qr.status === "cancelled" ? "\u5DF2\u53D6\u6D88\u626B\u7801" : `\u626B\u7801\u5931\u8D25\uFF1A${qr.error ?? "\u8BF7\u91CD\u8BD5"}`
        ),
        h(
          "div",
          { style: { display: "flex", gap: 8 } },
          h(
            "button",
            {
              type: "button",
              className: "cim-btn primary",
              onClick: () => void imStore.startQrLogin()
            },
            qr && qr.status === "waiting_scan" ? "\u5237\u65B0\u4E8C\u7EF4\u7801" : "\u751F\u6210\u624B\u673A QQ \u626B\u7801\u4E8C\u7EF4\u7801"
          ),
          qr && (qr.status === "starting" || qr.status === "waiting_scan" || qr.status === "scanned") ? h(
            "button",
            { type: "button", className: "cim-btn", onClick: () => void imStore.cancelQrLogin() },
            "\u53D6\u6D88"
          ) : null
        )
      )
    ),
    h(
      "div",
      { className: "cim-card" },
      h("div", { className: "cim-card-title" }, "\u65B9\u5F0F\u4E8C\uFF1A\u624B\u52A8\u586B\u5199 QQ \u5F00\u653E\u5E73\u53F0 AppID / AppSecret"),
      h(
        "div",
        { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 } },
        h("input", { className: "cim-input", placeholder: "\u673A\u5668\u4EBA\u540D\u79F0", value: name2, onChange: (e) => setName(e.target.value) }),
        h("input", { className: "cim-input", placeholder: "AppID (\u5982 102xxxxxx)", value: appId, onChange: (e) => setAppId(e.target.value) }),
        h("input", { className: "cim-input", type: "password", placeholder: "AppSecret\uFF08\u5728 DSH \u670D\u52A1\u5668\u4E0A\u660E\u6587\u4FDD\u5B58\uFF09", value: appSecret, onChange: (e) => setAppSecret(e.target.value) }),
        h("input", { className: "cim-input", placeholder: "\u4E3B\u4EBA OpenID\uFF08\u4EC5\u586B\u5199\u53EF\u4FE1\u7528\u6237\uFF09", value: ownerOpenid, onChange: (e) => setOwnerOpenid(e.target.value) }),
        ownerOpenid.trim() === "*" ? h("div", { className: "cim-tag warn" }, "\u8B66\u544A\uFF1A* \u4F1A\u5411\u6240\u6709\u79C1\u804A\u7528\u6237\u5F00\u653E\u7EC8\u7AEF\u548C\u6587\u4EF6\u5DE5\u5177\u3002") : null
      ),
      h(
        "div",
        { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" } },
        h(
          "select",
          { className: "cim-select", value: groupPolicy, onChange: (e) => setGroupPolicy(e.target.value) },
          h("option", { value: "allow_interject" }, "\u7FA4\u804A\u7B56\u7565\uFF1A\u5141\u8BB8\u975E @ \u9759\u9ED8\u65C1\u542C + psyche-core \u610F\u613F\u63D2\u8BDD"),
          h("option", { value: "mention_only" }, "\u7FA4\u804A\u7B56\u7565\uFF1A\u4EC5\u54CD\u5E94 @\u673A\u5668\u4EBA \u6D88\u606F")
        ),
        h(
          "button",
          { type: "button", className: "cim-btn primary", disabled: busy, onClick: () => void handleSaveManual() },
          "\u4FDD\u5B58\u673A\u5668\u4EBA\u914D\u7F6E"
        )
      ),
      msg ? h("div", { className: "cim-muted-text", style: { color: "#38bdf8" } }, msg) : null
    ),
    h(
      "div",
      { className: "cim-card" },
      h("div", { className: "cim-card-title" }, `\u5DF2\u914D\u7F6E\u673A\u5668\u4EBA (${props.bots.length})`),
      props.bots.length === 0 ? h("div", { className: "cim-muted-text" }, "\u6682\u65E0\u673A\u5668\u4EBA\uFF0C\u8BF7\u5148\u626B\u7801\u6216\u624B\u52A8\u6DFB\u52A0\u3002") : props.bots.map(
        (bot) => h(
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
          h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: 3 } },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 7, fontWeight: 600, fontSize: 13 } },
              h("span", { className: `cim-dot ${bot.connectionState === "connected" ? "online" : bot.connectionState}` }),
              bot.name,
              h("span", { className: "cim-tag info" }, `AppID: ${bot.appId || "\u672A\u586B"}`),
              bot.dryRun ? h("span", { className: "cim-tag warn" }, "\u8BD5\u8FD0\u884C") : null,
              bot.nonMentionGroupObserved ? h("span", { className: "cim-tag ok" }, "\u5DF2\u652F\u6301\u7FA4\u975E @ \u76D1\u542C") : null
            ),
            h(
              "div",
              { className: "cim-muted-text" },
              `\u72B6\u6001\uFF1A${bot.connectionState} \xB7 \u5BC6\u94A5\uFF1A${bot.appSecretSet ? "\u5DF2\u4FDD\u5B58\u5728\u670D\u52A1\u5668" : "\u7F3A\u5931"} \xB7 \u4E3B\u52A8\u642D\u8BDD\uFF1A${bot.allowProactive ? "\u5F00" : "\u5173"}${bot.lastError ? ` \xB7 \u9519\u8BEF\uFF1A${bot.lastError}` : ""}`
            )
          ),
          h(
            "div",
            { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            bot.connectionState === "connected" ? h("button", { type: "button", className: "cim-btn sm", onClick: () => void imStore.stopBot(bot.botId) }, "\u65AD\u5F00") : h("button", { type: "button", className: "cim-btn sm primary", onClick: () => void imStore.startBot(bot.botId) }, "\u542F\u52A8\u8FDE\u63A5"),
            h(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                onClick: () => void imStore.saveBot({ botId: bot.botId, dryRun: !bot.dryRun })
              },
              bot.dryRun ? "\u9000\u51FA\u8BD5\u8FD0\u884C" : "\u5207\u6362\u8BD5\u8FD0\u884C"
            ),
            h(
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
  const [extId, setExtId] = React.useState("");
  const [nickname, setNickname] = React.useState("");
  const [isOwner, setIsOwner] = React.useState(false);
  const [stkTag, setStkTag] = React.useState("");
  const stkFileRef = React.useRef(null);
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
  const handleUploadSticker = (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    const tag = stkTag.trim() || file.name.replace(/\.[^.]+$/, "");
    const reader = new FileReader();
    reader.onload = () => {
      const dataBase64 = typeof reader.result === "string" ? reader.result : "";
      if (dataBase64) {
        void imStore.uploadSticker({ tag, dataBase64, fileName: file.name }).then(() => setStkTag(""));
      }
    };
    reader.readAsDataURL(file);
  };
  return h(
    "div",
    { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 } },
    h(
      "div",
      { className: "cim-card" },
      h("div", { className: "cim-card-title" }, "OpenID \u6635\u79F0\u4E0E\u4E3B\u4EBA\u6620\u5C04\u5E93"),
      h(
        "div",
        { className: "cim-muted-text" },
        "\u817E\u8BAF\u5B98\u65B9 QQ \u673A\u5668\u4EBA\u4F7F\u7528\u52A0\u5BC6 OpenID \u6807\u8BC6\u7528\u6237\u3002\u5728\u6B64\u4E3A\u5E38\u89C1 OpenID \u7ED1\u5B9A\u771F\u5B9E\u6635\u79F0\u6216\u6807\u8BB0\u4E3A\u4E3B\u4EBA\uFF08\u4E3B\u4EBA\u79C1\u804A\u81EA\u52A8\u8DEF\u7531\u81F3\u5B8C\u6574\u5DE5\u5177 Preset\uFF0C\u5176\u4F59\u5168\u90E8\u5B89\u5168\u9694\u79BB\uFF09\u3002"
      ),
      h("input", { className: "cim-input", placeholder: "QQ OpenID", value: extId, onChange: (e) => setExtId(e.target.value) }),
      h("input", { className: "cim-input", placeholder: "\u79F0\u547C / \u6635\u79F0", value: nickname, onChange: (e) => setNickname(e.target.value) }),
      h(
        "div",
        { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
        h(
          "label",
          { style: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 } },
          h("input", { type: "checkbox", checked: isOwner, onChange: (e) => setIsOwner(Boolean(e.target.checked)) }),
          "\u6807\u8BB0\u4E3A\u4E3B\u4EBA (Owner)"
        ),
        h("button", { type: "button", className: "cim-btn sm primary", onClick: () => void handleAddAlias() }, "\u6DFB\u52A0\u6620\u5C04")
      ),
      props.aliases.map(
        (a) => h(
          "div",
          {
            key: a.key,
            style: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, paddingTop: 6, borderTop: "1px solid rgba(130,145,175,0.14)" }
          },
          h("span", null, `${a.nickname} (${a.externalId.slice(0, 12)}\u2026) `, a.isOwner ? h("span", { className: "cim-tag ok" }, "\u4E3B\u4EBA") : null),
          h("button", { type: "button", className: "cim-btn sm danger", onClick: () => void imStore.deleteAlias(a.key) }, "\u5220\u9664")
        )
      )
    ),
    h(
      "div",
      { className: "cim-card" },
      h("div", { className: "cim-card-title" }, `\u8868\u60C5\u5305\u5E93 (${props.stickers.length}) \xB7 Phase 1/2 \u590D\u7528`),
      h(
        "div",
        { className: "cim-muted-text" },
        "\u4E0A\u4F20\u8868\u60C5\u5305\u5E76\u6253\u6807\u7B7E\uFF08\u4F8B\u5982\u300C\u5F00\u5FC3\u300D\u300C\u6478\u6478\u300D\u300C\u65E0\u8BED\u300D\uFF09\u3002\u4E0D\u4EC5\u53EF\u5728\u524D\u7AEF IM \u4E00\u952E\u53D1\u9001\uFF0C\u6A21\u578B\u56DE\u590D\u542B [\u8868\u60C5:\u5F00\u5FC3] \u6216\u672A\u6765 psyche-core Phase 2 \u8BED\u4E49\u5339\u914D\u5747\u53EF\u76F4\u63A5\u901A\u8FC7 QQ \u53D1\u51FA\uFF01"
      ),
      h(
        "div",
        { style: { display: "flex", gap: 6 } },
        h("input", { className: "cim-input", style: { flex: 1 }, placeholder: "\u8868\u60C5\u6807\u7B7E\uFF08\u5982 \u5F00\u5FC3 / \u62B1\u62B1\uFF09", value: stkTag, onChange: (e) => setStkTag(e.target.value) }),
        h("button", { type: "button", className: "cim-btn sm primary", onClick: () => stkFileRef.current?.click() }, "\u4E0A\u4F20\u56FE\u7247"),
        h("input", { ref: stkFileRef, type: "file", accept: "image/*", style: { display: "none" }, onChange: handleUploadSticker })
      ),
      h(
        "div",
        { className: "cim-sticker-grid" },
        props.stickers.map(
          (s) => h(
            "div",
            { key: s.stickerId, className: "cim-sticker-tile" },
            h("img", { src: s.assetUrl, alt: s.tag }),
            h("span", { style: { fontSize: 11 } }, s.tag),
            h(
              "button",
              { type: "button", className: "cim-btn sm danger", style: { padding: "1px 6px", fontSize: 10 }, onClick: () => void imStore.deleteSticker(s.stickerId) },
              "\u5220"
            )
          )
        )
      )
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
var h2 = React2.createElement;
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
  return h2(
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
    React2.useEffect(() => {
      if (sessionId) void imStore.loadSession(sessionId);
    }, [sessionId]);
    if (!sessionId) return null;
    const detail = state.sessionsById[sessionId];
    const binding = detail?.binding ?? state.bindings.find((b) => b.sessionId === sessionId) ?? null;
    const bot = detail?.bot ?? (binding ? state.bots.find((b) => b.botId === binding.botId) ?? null : null);
    const life = detail?.companionSnapshot?.lifeState;
    return h2(
      "div",
      { className: "cim-reset cim-header-bar" },
      binding ? h2(
        "button",
        {
          type: "button",
          className: `cim-pill ${binding.syncEnabled ? "cim-active" : "cim-warn"}`,
          title: "\u70B9\u51FB\u5207\u6362\u662F\u5426\u5C06\u5F53\u524D\u4F1A\u8BDD\u56DE\u590D\u540C\u6B65\u53D1\u5F80 QQ",
          onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled })
        },
        h2("span", {
          className: `cim-dot ${bot?.connectionState === "connected" ? "online" : bot?.connectionState ?? ""}`
        }),
        binding.syncEnabled ? `${binding.conversationType === "group" ? "QQ\u7FA4" : "QQ"} \u540C\u6B65\u4E2D` : "QQ \u4EC5\u672C\u5730"
      ) : null,
      life ? h2(
        "span",
        { className: "cim-pill", title: `\u7CBE\u529B ${Math.round(Number(life.energy ?? 0))}% \xB7 ${life.sleepState}` },
        `${life.moodDesc ?? "\u5E73\u9759"} \xB7 \u26A1${Math.round(Number(life.energy ?? 0))}`
      ) : null,
      h2(
        "button",
        {
          type: "button",
          className: "cim-pill cim-active",
          title: "\u5728\u4F1A\u8BDD\u53F3\u4FA7\u505C\u9760\u680F\u6253\u5F00\u4F34\u4FA3 IM \u5B9E\u65F6\u6C14\u6CE1\u7A97\u53E3",
          onClick: () => openRightImPane(ctx)
        },
        h2(CompanionImIcon, { size: 13 }),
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
  return h2(
    "details",
    { className: "cim-reset cim-turn-tail" },
    h2(
      "summary",
      null,
      h2("span", { className: `cim-dot ${matched.status === "failed" ? "error" : "online"}` }),
      statusLabel,
      matched.moodDesc ? h2("span", { className: "cim-tag" }, matched.moodDesc) : null,
      matched.source === "proactive_outbox" ? h2("span", { className: "cim-tag purple" }, "\u4E3B\u52A8\u642D\u8BDD") : null
    ),
    h2(
      "div",
      { className: "cim-turn-tail-body" },
      matched.bubbles.map(
        (b, i) => h2(
          "div",
          { key: i, style: { display: "flex", gap: 6, alignItems: "baseline" } },
          h2("span", { className: b.delivered !== false ? "cim-tag ok" : "cim-tag warn" }, `#${i + 1}`),
          h2(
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
    return h2(
      "div",
      { className: "cim-reset cim-input-dock" },
      h2(
        "div",
        { className: "cim-input-dock-left" },
        binding ? h2(
          React2.Fragment,
          null,
          h2("span", { className: "cim-tag info" }, binding.conversationType === "group" ? "QQ \u7FA4\u804A" : "QQ \u79C1\u804A"),
          h2("span", { style: { fontWeight: 500 } }, binding.title),
          (() => {
            const pw = passiveWindowLabel(binding);
            return h2("span", { className: `cim-tag ${pw.fresh ? "ok" : "warn"}` }, pw.text);
          })(),
          h2("span", { className: "cim-muted-text" }, `Preset: ${binding.presetId}`)
        ) : null,
        pendingOutboxCount > 0 ? h2("span", { className: "cim-tag purple" }, `\u5F85\u53D1\u4E3B\u52A8\u642D\u8BDD ${pendingOutboxCount}`) : null
      ),
      h2(
        "div",
        { className: "cim-input-dock-right" },
        binding ? h2(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled })
          },
          binding.syncEnabled ? "\u53D1\u5F80 QQ\uFF1A\u5F00" : "\u53D1\u5F80 QQ\uFF1A\u5173\uFF08\u4EC5\u672C\u5730\uFF09"
        ) : null,
        h2(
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
  const [subTab, setSubTab] = React2.useState("chat");
  const [bindBotId, setBindBotId] = React2.useState("");
  const [bindType, setBindType] = React2.useState("direct");
  const [bindChatId, setBindChatId] = React2.useState("");
  const [bindMsg, setBindMsg] = React2.useState(null);
  const [editingTitle, setEditingTitle] = React2.useState(false);
  const [titleDraft, setTitleDraft] = React2.useState("");
  React2.useEffect(() => {
    if (sessionId) void imStore.loadSession(sessionId, true);
  }, [sessionId]);
  React2.useEffect(() => {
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
  return h2(
    "div",
    { className: "cim-reset cim-right-pane" },
    h2(
      "div",
      { className: "cim-pane-header" },
      h2(
        "div",
        { className: "cim-pane-title" },
        h2(CompanionImIcon, { size: 15 }),
        editingTitle && binding ? h2("input", {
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
        }) : h2("span", null, binding ? binding.title : "\u4F1A\u8BDD\u4F34\u4FA3 IM"),
        binding && !editingTitle ? h2(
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
        h2("span", { className: `cim-dot ${state.sseConnected ? "online" : "connecting"}`, title: state.sseConnected ? "SSE \u5B9E\u65F6\u8FDE\u63A5\u4E2D" : "\u91CD\u8FDE\u4E2D" })
      ),
      binding ? h2(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 5 } },
        (() => {
          const pw = passiveWindowLabel(binding);
          return h2("span", { className: `cim-tag ${pw.fresh ? "ok" : "warn"}` }, pw.text);
        })(),
        h2(
          "button",
          {
            type: "button",
            className: "cim-btn sm",
            onClick: () => void imStore.updateBinding(binding.bindingKey, { syncEnabled: !binding.syncEnabled })
          },
          binding.syncEnabled ? "QQ\u540C\u6B65:\u5F00" : "QQ\u540C\u6B65:\u5173"
        ),
        h2(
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
    h2(
      "div",
      { className: "cim-subtabs" },
      h2("button", { type: "button", className: `cim-subtab ${subTab === "chat" ? "active" : ""}`, onClick: () => setSubTab("chat") }, "\u6C14\u6CE1\u804A\u5929"),
      h2("button", { type: "button", className: `cim-subtab ${subTab === "psyche" ? "active" : ""}`, onClick: () => setSubTab("psyche") }, "\u60C5\u7EEA\u4E0E Outbox"),
      h2("button", { type: "button", className: `cim-subtab ${subTab === "bind" ? "active" : ""}`, onClick: () => setSubTab("bind") }, binding ? "\u7ED1\u5B9A\u8BBE\u7F6E" : "\u7ED1\u5B9A QQ")
    ),
    subTab === "chat" ? h2(
      React2.Fragment,
      null,
      h2(TimelineBubbleList, { timeline: detail?.timeline ?? [] }),
      sessionId ? h2(ImComposerBar, {
        sessionId,
        binding,
        stickers: state.stickers,
        onSent: () => void imStore.loadSession(sessionId, true)
      }) : null
    ) : subTab === "psyche" ? h2(
      "div",
      { style: { flex: 1, overflowY: "auto", padding: 12 } },
      h2(PsycheStatusCard, { sessionId, detail })
    ) : h2(
      "div",
      { style: { flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10 } },
      h2(
        "div",
        { className: "cim-card" },
        h2("div", { className: "cim-card-title" }, binding ? "\u5F53\u524D\u4F1A\u8BDD QQ \u7ED1\u5B9A\u4FE1\u606F" : "\u5C06\u5F53\u524D\u4F1A\u8BDD\u7ED1\u5B9A\u5230 QQ \u9891\u9053"),
        binding ? h2(
          "div",
          { className: "cim-muted-text" },
          `\u6E20\u9053\uFF1A${binding.platform} \xB7 ${binding.conversationType === "group" ? "\u7FA4\u804A" : "\u79C1\u804A"} \xB7 ChatID: ${binding.chatId} \xB7 \u5B89\u5168 Preset: ${binding.presetId}`
        ) : h2("div", { className: "cim-muted-text" }, "\u624B\u673A QQ \u53D1\u6765\u7684\u7B2C\u4E00\u6761\u6D88\u606F\u4F1A\u81EA\u52A8\u5EFA\u4F1A\u8BDD\u5E76\u7ED1\u5B9A\uFF1B\u4F60\u4E5F\u53EF\u4EE5\u5728\u8FD9\u91CC\u624B\u52A8\u5C06\u5F53\u524D DSH \u4F1A\u8BDD\u5173\u8054\u5230\u6307\u5B9A QQ OpenID\u3002"),
        state.bots.length === 0 ? h2("div", { className: "cim-muted-text", style: { color: "#fbbf24" } }, "\u8BF7\u5148\u5728\u5DE6\u4FA7\u8FB9\u680F\u300C\u4F34\u4FA3 IM\u300D\u5DE5\u4F5C\u53F0\u626B\u7801\u6216\u6DFB\u52A0 QQ \u673A\u5668\u4EBA\u3002") : h2(
          React2.Fragment,
          null,
          h2(
            "select",
            { className: "cim-select", value: bindBotId, onChange: (e) => setBindBotId(e.target.value) },
            state.bots.map((b) => h2("option", { key: b.botId, value: b.botId }, `${b.name} (${b.appId})`))
          ),
          h2(
            "select",
            { className: "cim-select", value: bindType, onChange: (e) => setBindType(e.target.value) },
            h2("option", { value: "direct" }, "\u79C1\u804A (C2C OpenID)"),
            h2("option", { value: "group" }, "\u7FA4\u804A (Group OpenID)")
          ),
          h2("input", {
            className: "cim-input",
            placeholder: "\u76EE\u6807 OpenID",
            value: bindChatId,
            onChange: (e) => setBindChatId(e.target.value)
          }),
          h2("button", { type: "button", className: "cim-btn primary", onClick: () => void handleBind() }, "\u786E\u8BA4\u7ED1\u5B9A")
        ),
        bindMsg ? h2("div", { className: "cim-muted-text", style: { color: "#38bdf8" } }, bindMsg) : null
      )
    )
  );
}
function CompanionImWorkbenchPage() {
  const state = useImStore();
  const [tab, setTab] = React2.useState("im");
  const [selectedSessionId, setSelectedSessionId] = React2.useState("");
  const [editingWbTitle, setEditingWbTitle] = React2.useState(false);
  const [wbTitleDraft, setWbTitleDraft] = React2.useState("");
  React2.useEffect(() => {
    void imStore.refreshBootstrap();
    void imStore.loadPsycheOverview();
  }, []);
  React2.useEffect(() => {
    if (!selectedSessionId && state.bindings.length > 0) {
      setSelectedSessionId(state.bindings[0].sessionId);
    }
  }, [selectedSessionId, state.bindings]);
  React2.useEffect(() => {
    if (selectedSessionId) {
      void imStore.loadSession(selectedSessionId, true);
    }
  }, [selectedSessionId]);
  const activeDetail = selectedSessionId ? state.sessionsById[selectedSessionId] ?? null : null;
  const activeBinding = activeDetail?.binding ?? state.bindings.find((b) => b.sessionId === selectedSessionId) ?? null;
  return h2(
    "div",
    { className: "cim-reset cim-workbench" },
    h2(
      "div",
      { className: "cim-wb-topbar" },
      h2(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 10 } },
        h2(CompanionImIcon, { size: 20 }),
        h2("strong", { style: { fontSize: 15 } }, "\u4F34\u4FA3 IM \xB7 QQ \u5B98\u65B9\u63A5\u5165\u4E0E\u4F1A\u8BDD\u4E2D\u67A2"),
        h2("span", { className: state.bridgeConnected ? "cim-tag ok" : "cim-tag warn" }, state.bridgeConnected ? `psyche-core v${state.bridgeVersion ?? ""}` : "psyche-core \u672A\u6302\u8F7D"),
        h2("span", { className: state.sseConnected ? "cim-tag info" : "cim-tag" }, state.sseConnected ? "\u5B9E\u65F6\u540C\u6B65\u5728\u7EBF" : "\u79BB\u7EBF")
      ),
      h2(
        "div",
        { className: "cim-wb-tabs" },
        h2("button", { type: "button", className: `cim-btn sm ${tab === "im" ? "primary" : ""}`, onClick: () => setTab("im") }, `\u5B9E\u65F6 IM (${state.bindings.length})`),
        h2("button", { type: "button", className: `cim-btn sm ${tab === "bots" ? "primary" : ""}`, onClick: () => setTab("bots") }, `QQ \u626B\u7801\u4E0E\u673A\u5668\u4EBA (${state.bots.length})`),
        h2("button", { type: "button", className: `cim-btn sm ${tab === "assets" ? "primary" : ""}`, onClick: () => setTab("assets") }, "\u8868\u60C5\u5305\u4E0E\u522B\u540D\u5E93"),
        h2("button", { type: "button", className: `cim-btn sm ${tab === "system" ? "primary" : ""}`, onClick: () => setTab("system") }, "\u5168\u5C40\u8BBE\u7F6E\u4E0E\u5065\u5EB7")
      )
    ),
    tab === "im" ? h2(
      "div",
      { className: "cim-wb-grid" },
      // Left column: Contacts & Groups
      h2(
        "div",
        { className: "cim-wb-col" },
        h2(
          "div",
          { style: { padding: "10px 12px", fontSize: 12, fontWeight: 600, borderBottom: "1px solid rgba(130,145,175,0.16)", display: "flex", justifyContent: "space-between" } },
          h2("span", null, "\u4F1A\u8BDD\u4E0E\u9891\u9053\u5217\u8868"),
          h2("button", { type: "button", className: "cim-btn sm", onClick: () => void imStore.refreshBootstrap() }, "\u5237\u65B0")
        ),
        state.bindings.length === 0 ? h2(
          "div",
          { style: { padding: 14, display: "flex", flexDirection: "column", gap: 10 } },
          h2("div", { className: "cim-muted-text" }, "\u6682\u65E0 QQ \u4F1A\u8BDD\u3002\u5B8C\u6210\u300CQQ \u626B\u7801\u63A5\u5165\u300D\u540E\uFF0C\u79C1\u804A\u6216\u7FA4\u91CC @\u673A\u5668\u4EBA \u5373\u53EF\u81EA\u52A8\u51FA\u73B0\uFF1B\u4E5F\u53EF\u4EE5\u5148\u6253\u5F00\u4EFB\u610F DSH \u4F1A\u8BDD\u7A97\u53E3\u7684\u53F3\u4FA7\u300C\u4F34\u4FA3 IM\u300D\u680F\u4F53\u9A8C\uFF01"),
          h2("button", { type: "button", className: "cim-btn primary", onClick: () => setTab("bots") }, "\u524D\u5F80 QQ \u626B\u7801\u63A5\u5165")
        ) : state.bindings.map(
          (b) => h2(
            "div",
            {
              key: b.bindingKey,
              className: `cim-contact-item ${b.sessionId === selectedSessionId ? "active" : ""}`,
              onClick: () => setSelectedSessionId(b.sessionId)
            },
            h2("div", { className: "cim-avatar" }, b.conversationType === "group" ? "\u7FA4" : "Q"),
            h2(
              "div",
              { style: { flex: 1, minWidth: 0 } },
              h2("div", { style: { fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, b.title),
              h2(
                "div",
                { className: "cim-muted-text", style: { display: "flex", gap: 5, marginTop: 2 } },
                h2("span", null, b.syncEnabled ? "\u540C\u6B65\u4E2D" : "\u4EC5\u672C\u5730"),
                b.dryRun ? h2("span", { style: { color: "#fbbf24" } }, "\u8BD5\u8FD0\u884C") : null
              )
            )
          )
        )
      ),
      // Center column: Live bubble chat + composer
      h2(
        "div",
        { className: "cim-wb-col", style: { overflow: "hidden" } },
        h2(
          "div",
          { className: "cim-pane-header" },
          h2(
            "div",
            { className: "cim-pane-title" },
            editingWbTitle && activeBinding ? h2("input", {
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
            }) : h2("span", null, activeBinding ? `${activeBinding.title} (${activeBinding.presetId})` : "\u8BF7\u9009\u62E9\u5DE6\u4FA7\u4F1A\u8BDD"),
            activeBinding && !editingWbTitle ? h2(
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
          activeBinding ? h2(
            "div",
            { style: { display: "flex", gap: 6, alignItems: "center" } },
            (() => {
              const pw = passiveWindowLabel(activeBinding);
              return h2("span", { className: `cim-tag ${pw.fresh ? "ok" : "warn"}` }, pw.text);
            })(),
            h2(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { syncEnabled: !activeBinding.syncEnabled })
              },
              activeBinding.syncEnabled ? "\u6682\u505C QQ \u540C\u6B65" : "\u5F00\u542F QQ \u540C\u6B65"
            ),
            h2(
              "button",
              {
                type: "button",
                className: "cim-btn sm",
                onClick: () => void imStore.updateBinding(activeBinding.bindingKey, { dryRun: !activeBinding.dryRun })
              },
              activeBinding.dryRun ? "\u9000\u51FA\u8BD5\u8FD0\u884C" : "\u5207\u6362\u8BD5\u8FD0\u884C"
            ),
            h2(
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
        h2(TimelineBubbleList, { timeline: activeDetail?.timeline ?? [] }),
        selectedSessionId ? h2(ImComposerBar, {
          sessionId: selectedSessionId,
          binding: activeBinding,
          stickers: state.stickers,
          onSent: () => void imStore.loadSession(selectedSessionId, true)
        }) : null
      ),
      // Right column: Live psyche-core inspector + Outbox
      h2(
        "div",
        { className: "cim-wb-col cim-inspector", style: { padding: 12 } },
        h2(PsycheStatusCard, { sessionId: selectedSessionId, detail: activeDetail })
      )
    ) : tab === "bots" ? h2("div", { className: "cim-scroll-page" }, h2(QrAndBotPanel, { bots: state.bots, qrSession: state.qrSession })) : tab === "assets" ? h2("div", { className: "cim-scroll-page" }, h2(AliasesAndStickersPanel, { aliases: state.aliases, stickers: state.stickers })) : h2(
      "div",
      { className: "cim-scroll-page" },
      h2(
        "div",
        { className: "cim-card" },
        h2("div", { className: "cim-card-title" }, "\u5168\u5C40\u603B\u5F00\u5173\u4E0E\u5B89\u5168\u9694\u79BB\u7B56\u7565"),
        h2(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 10, fontSize: 13 } },
          h2(
            "label",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h2("input", {
              type: "checkbox",
              checked: state.settings.globalEnabled,
              onChange: (e) => void imStore.updateSettings({ globalEnabled: Boolean(e.target.checked) })
            }),
            "\u542F\u7528\u4F34\u4FA3 IM \u6D88\u606F\u7F51\u5173\u603B\u5F00\u5173"
          ),
          h2(
            "label",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h2("input", {
              type: "checkbox",
              checked: state.settings.globalDryRun,
              onChange: (e) => void imStore.updateSettings({ globalDryRun: Boolean(e.target.checked) })
            }),
            "\u5168\u5C40\u8BD5\u8FD0\u884C\u6A21\u5F0F\uFF08\u4EC5\u5728\u524D\u7AEF IM \u6F14\u7EC3\uFF0C\u4E0D\u5B9E\u9645\u5411\u5916\u7F51 QQ \u53D1\u9001\u6D88\u606F\uFF09"
          ),
          h2(
            "label",
            { style: { display: "flex", alignItems: "center", gap: 8 } },
            h2("input", {
              type: "checkbox",
              checked: state.settings.defaultSyncDshToQq,
              onChange: (e) => void imStore.updateSettings({ defaultSyncDshToQq: Boolean(e.target.checked) })
            }),
            "\u65B0\u7ED1\u5B9A\u4F1A\u8BDD\u9ED8\u8BA4\u5F00\u542F\u300CDSH \u7A97\u53E3 \u21C4 QQ \u53CC\u5411\u540C\u6B65\u300D"
          ),
          h2(
            "div",
            { className: "cim-muted-text" },
            `\u53CC\u8F68\u5B89\u5168\u9694\u79BB Preset\uFF1A\u4E3B\u4EBA\u79C1\u804A \u2192 ${state.presets.owner}\uFF08\u5B8C\u6574\u672C\u673A\u5DE5\u5177\uFF09 \uFF5C \u7FA4\u804A\u4E0E\u975E\u4E3B\u4EBA\u79C1\u804A \u2192 ${state.presets.social}\uFF08\u96F6 Shell / \u96F6\u6587\u4EF6\u7CFB\u7EDF\u5DE5\u5177\uFF09`
          )
        )
      ),
      h2(
        "div",
        { className: "cim-card" },
        h2(
          "div",
          { className: "cim-card-title" },
          "psyche-core \u540C\u6E90\u5065\u5EB7\u5FEB\u7167 (/api/companion/overview)",
          h2("button", { type: "button", className: "cim-btn sm", onClick: () => void imStore.loadPsycheOverview() }, "\u5237\u65B0")
        ),
        state.psycheOverview ? h2(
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
        ) : h2("div", { className: "cim-muted-text" }, "\u540C\u6E90 /api/companion/overview \u6682\u65E0\u54CD\u5E94\u6216\u5C1A\u672A\u542F\u7528 dsh-companion-lab\u3002")
      )
    )
  );
}
function apply(ctx) {
  const slots = safeGetClientService(ctx, "slots");
  if (!slots) return;
  const stopStyles = installCompanionImStyles();
  const SessionHeaderImActions = makeSessionHeaderActions(ctx);
  const SessionInputImDock = makeSessionInputDock(ctx);
  const registerAll = () => {
    const cleanups = [stopStyles];
    const addCleanup = (fn) => {
      if (typeof fn === "function") cleanups.push(fn);
    };
    addCleanup(
      slots.inject?.(
        "sidebar.session.row.leading",
        () => slots.register(
          { name: "sidebar.session.row.leading", id: "dsh-companion-im-row-badge", order: 5 },
          SessionRowQqBadge
        )
      )
    );
    addCleanup(
      slots.inject?.(
        "conversation.session.header.actions",
        () => slots.register(
          { name: "conversation.session.header.actions", id: "dsh-companion-im-header", order: 20 },
          SessionHeaderImActions
        )
      )
    );
    addCleanup(
      slots.inject?.(
        "conversation.chat.turnTail",
        () => slots.register(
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
      slots.inject?.(
        "conversation.input.dock",
        () => slots.register(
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
      slots.inject?.(
        "sidebar.right.pane.tab",
        () => slots.register(
          { name: "sidebar.right.pane.tab", key: RIGHT_TAB_ID },
          SessionImRightPane
        )
      )
    );
    addCleanup(
      slots.inject?.(
        "main",
        () => slots.register({ name: "main", key: PANEL_ID }, CompanionImWorkbenchPage)
      )
    );
    addCleanup(
      slots.inject?.(
        "sidebar.panellist",
        () => slots.register(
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
