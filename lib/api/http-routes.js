/**
 * Same-origin HTTP & SSE route handler mounted under `/api/companion-im` on DSH's `ctx.webServer`.
 *
 * Security guarantees:
 *   - Mounted with DSH `auth: 'required'` so all requests inherit DSH's Host/Origin/session auth.
 *   - `appSecret` is NEVER returned in any JSON response (only `appSecretSet: boolean`).
 *   - Local media/sticker serving sanitizes filenames strictly (no path traversal).
 *   - JSON request bodies are bounded (12 MiB cap for base64 image/sticker uploads).
 */

import { createReadStream } from 'node:fs';
                                                                 
                                                                 
import { bindingAudience } from '../state-store.js';
import { validateRoutes } from '../hub/dsh-models.js';
import { parseMediaConfig, publicMediaConfig } from '../multimodal.js';

const MAX_JSON_BODY_BYTES = 12 * 1024 * 1024; // 12 MiB

function sendJson(res                , status        , payload         )       {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req                 )                               {
  const chunks           = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw Object.assign(new Error('请求体超过 12 MiB 限制'), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw Object.assign(new Error('无效的 JSON 请求体'), { statusCode: 400 });
  }
}

export function createCompanionImHttpHandler(
  hub                     ,
)                                                               {
  return async (req                 , res                ) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const rawPath = parsedUrl.pathname;
    const prefix = '/api/companion-im';
    const subPath = rawPath.startsWith(prefix) ? rawPath.slice(prefix.length) || '/' : rawPath;

    try {
      // ---------- Health & Bootstrap ----------
      if (method === 'GET' && (subPath === '/' || subPath === '/health')) {
        const bridge = hub.resolveBridge();
        sendJson(res, 200, {
          ok: true,
          plugin: 'dsh-companion-im',
          version: '0.8.0',
          bridgeConnected: Boolean(bridge),
          bridgeVersion: bridge?.pluginVersion ?? null,
          botsCount: hub.store.listBots().length,
          bindingsCount: hub.store.listBindings().length,
          sseClients: hub.sse.clientCount,
        });
        return;
      }

      if (method === 'GET' && subPath === '/bootstrap') {
        sendJson(res, 200, { ok: true, ...hub.getBootstrapPayload() });
        return;
      }

      // ---------- Live SSE Stream ----------
      if (method === 'GET' && subPath === '/events') {
        const sessionFilter = parsedUrl.searchParams.get('sessionId')?.trim() || null;
        hub.sse.attach(res, sessionFilter);
        return;
      }

      // ---------- Sessions & Deeply Coupled Timeline ----------
      if (method === 'GET' && subPath === '/sessions') {
        const bindings = hub.store.listBindings();
        const botsById = new Map(hub.listPublicBots().map((b) => [b.botId, b]));
        const items = bindings.map((b) => ({
          binding: b,
          bot: botsById.get(b.botId) ?? null,
          lastEntry: hub.store.getTimeline(b.sessionId, 1)[0] ?? null,
        }));
        sendJson(res, 200, { ok: true, sessions: items });
        return;
      }

      if (method === 'GET' && subPath === '/session') {
        const sessionId = parsedUrl.searchParams.get('sessionId')?.trim();
        if (!sessionId) {
          sendJson(res, 400, { ok: false, error: '缺少 sessionId 参数' });
          return;
        }
        sendJson(res, 200, { ok: true, ...hub.getSessionDetail(sessionId) });
        return;
      }

      if (method === 'POST' && subPath === '/session/group-trial') {
        if (req.headers['sec-fetch-site'] === 'cross-site' ||
            req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
          sendJson(res, 403, { ok: false, error: '请在 IM 工作台内操作' });
          return;
        }
        const body = await readJsonBody(req);
        const sessionId = String(body.sessionId ?? '').trim();
        const binding = hub.store.getBindingBySessionId(sessionId);
        const bridge = hub.resolveBridge();
        if (!binding || binding.conversationType !== 'group' || !bridge?.manageGroupTrial) {
          sendJson(res, 400, { ok: false, error: '需要已绑定的群聊和支持局部试验的 PsycheCore' });
          return;
        }
        try {
          const result = bridge.manageGroupTrial(sessionId, {
            action: body.action, layer: body.layer, rule: body.rule, hours: body.hours,
            token: body.token, revision: body.revision, adaptive: body.adaptive, reserve: body.reserve,
          });
          sendJson(res, 200, { ok: true, result });
        } catch (err) {
          const message = err instanceof Error && /^[\u4e00-\u9fff]/.test(err.message)
            ? err.message : '配置已变化或暂不可用，请刷新';
          sendJson(res, 400, { ok: false, error: message });
        }
        return;
      }

      if (method === 'POST' && subPath === '/session/send') {
        const body = await readJsonBody(req);
        const sessionId = String(body.sessionId ?? '').trim();
        if (!sessionId) {
          sendJson(res, 400, { ok: false, error: '缺少 sessionId' });
          return;
        }
        const result = await hub.sendFromFrontendIm({
          sessionId,
          text: typeof body.text === 'string' ? body.text : undefined,
          mode:
            body.mode === 'direct_qq' || body.mode === 'simulate_inbound' || body.mode === 'to_agent'
              ? body.mode
              : 'to_agent',
          deliverToQq: typeof body.deliverToQq === 'boolean' ? body.deliverToQq : undefined,
          stickerId: typeof body.stickerId === 'string' ? body.stickerId : undefined,
          imageBase64: typeof body.imageBase64 === 'string' ? body.imageBase64 : undefined,
          imageName: typeof body.imageName === 'string' ? body.imageName : undefined,
          simulateSenderId: typeof body.simulateSenderId === 'string' ? body.simulateSenderId : undefined,
          simulateSenderName: typeof body.simulateSenderName === 'string' ? body.simulateSenderName : undefined,
          simulateDirectMentioned:
            typeof body.simulateDirectMentioned === 'boolean' ? body.simulateDirectMentioned : undefined,
        });
        sendJson(res, result.ok ? 200 : 400, result);
        return;
      }

      if (method === 'POST' && subPath === '/session/bind') {
        const body = await readJsonBody(req);
        const sessionId = String(body.sessionId ?? '').trim();
        const botId = String(body.botId ?? '').trim();
        const chatId = String(body.chatId ?? '').trim();
        const conversationType = body.conversationType === 'group' ? 'group' : 'direct';
        if (!sessionId || !botId || !chatId) {
          sendJson(res, 400, { ok: false, error: 'sessionId、botId、chatId 均不能为空' });
          return;
        }
        const binding = hub.bindExistingSession({
          sessionId,
          botId,
          conversationType,
          chatId,
          title: typeof body.title === 'string' ? body.title : undefined,
          syncEnabled: typeof body.syncEnabled === 'boolean' ? body.syncEnabled : undefined,
          dryRun: typeof body.dryRun === 'boolean' ? body.dryRun : undefined,
        });
        sendJson(res, 200, { ok: true, binding });
        return;
      }

      if (method === 'PATCH' && subPath === '/binding') {
        const body = await readJsonBody(req);
        const bindingKey = String(body.bindingKey ?? '').trim();
        if (!bindingKey) {
          sendJson(res, 400, { ok: false, error: '缺少 bindingKey' });
          return;
        }
        const patch                          = {};
        if (typeof body.syncEnabled === 'boolean') patch.syncEnabled = body.syncEnabled;
        if (typeof body.searchEnabled === 'boolean') patch.searchEnabled = body.searchEnabled;
        if (body.searchEnabled === false || body.syncEnabled === false || body.dryRun === true) hub.search.cancel(bindingKey);
        if (typeof body.dryRun === 'boolean') patch.dryRun = body.dryRun;
        let updated = Object.keys(patch).length > 0 ? hub.store.updateBinding(bindingKey, patch) : hub.store.getBinding(bindingKey);
        if (typeof body.title === 'string' && body.title.trim()) {
          updated = await hub.renameBinding(bindingKey, body.title.trim());
        } else if (updated && Object.keys(patch).length > 0) {
          hub.sse.publish('binding_updated', { binding: updated }, updated.sessionId);
        }
        if (!updated) {
          sendJson(res, 404, { ok: false, error: '找不到该会话绑定' });
          return;
        }
        sendJson(res, 200, { ok: true, binding: updated });
        return;
      }

      if (method === 'POST' && subPath === '/binding/reset') {
        const body = await readJsonBody(req);
        const bindingKey = String(body.bindingKey ?? '').trim();
        if (!bindingKey) {
          sendJson(res, 400, { ok: false, error: '缺少 bindingKey' });
          return;
        }
        const updated = await hub.resetBindingSession(bindingKey);
        if (!updated) {
          sendJson(res, 404, { ok: false, error: '找不到该会话绑定' });
          return;
        }
        sendJson(res, 200, { ok: true, binding: updated });
        return;
      }

      // ---------- Bots CRUD & Lifecycle ----------
      if (method === 'GET' && subPath === '/bots') {
        sendJson(res, 200, { ok: true, bots: hub.listPublicBots() });
        return;
      }

      if (method === 'POST' && subPath === '/bots') {
        const body = await readJsonBody(req);
        const bot = hub.upsertBot({
          botId: typeof body.botId === 'string' ? body.botId : undefined,
          name: typeof body.name === 'string' ? body.name : undefined,
          platform: body.platform,
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          dryRun: typeof body.dryRun === 'boolean' ? body.dryRun : undefined,
          appId: typeof body.appId === 'string' ? body.appId : undefined,
          appSecret: typeof body.appSecret === 'string' ? body.appSecret : undefined,
          ownerOpenid: typeof body.ownerOpenid === 'string' ? body.ownerOpenid : undefined,
          groupPolicy: body.groupPolicy === 'mention_only' || body.groupPolicy === 'allow_interject'
            ? body.groupPolicy
            : undefined,
          markdownEnabled: typeof body.markdownEnabled === 'boolean' ? body.markdownEnabled : undefined,
          allowProactive: typeof body.allowProactive === 'boolean' ? body.allowProactive : undefined,
        });
        sendJson(res, 200, { ok: true, bot });
        return;
      }

      const botActionMatch = subPath.match(/^\/bots\/([^/]+)(?:\/(start|stop))?$/);
      if (botActionMatch) {
        const botId = decodeURIComponent(botActionMatch[1]);
        const action = botActionMatch[2];
        if (method === 'PATCH' && !action) {
          const body = await readJsonBody(req);
          const bot = hub.upsertBot({ ...body, botId });
          sendJson(res, 200, { ok: true, bot });
          return;
        }
        if (method === 'DELETE' && !action) {
          const deleted = await hub.deleteBot(botId);
          sendJson(res, deleted ? 200 : 404, { ok: deleted });
          return;
        }
        if (method === 'POST' && action === 'start') {
          const bot = await hub.startBot(botId);
          sendJson(res, 200, { ok: true, bot });
          return;
        }
        if (method === 'POST' && action === 'stop') {
          const bot = await hub.stopBot(botId);
          sendJson(res, 200, { ok: true, bot });
          return;
        }
      }

      // ---------- Mobile QQ QR-Scan Onboarding ----------
      if (method === 'POST' && subPath === '/qq/qr/start') {
        const snap = await hub.qrLogin.start();
        sendJson(res, 200, { ok: true, qrSession: snap });
        return;
      }

      if (method === 'GET' && subPath === '/qq/qr/status') {
        sendJson(res, 200, { ok: true, qrSession: hub.qrLogin.getCurrent() });
        return;
      }

      if (method === 'POST' && subPath === '/qq/qr/cancel') {
        hub.qrLogin.cancel();
        sendJson(res, 200, { ok: true, qrSession: hub.qrLogin.getCurrent() });
        return;
      }

      // ---------- OpenID Nickname Aliases ----------
      if (method === 'POST' && subPath === '/aliases') {
        const body = await readJsonBody(req);
        const platform = body.platform || 'qq_official';
        const externalId = String(body.externalId ?? '').trim();
        const nickname = String(body.nickname ?? '').trim();
        if (!externalId || !nickname) {
          sendJson(res, 400, { ok: false, error: 'externalId 和 nickname 不能为空' });
          return;
        }
        const record = hub.store.upsertAlias({
          key: `${platform}:${externalId}`,
          platform,
          externalId,
          nickname,
          note: String(body.note ?? '').trim(),
          isOwner: Boolean(body.isOwner),
          updatedAt: new Date().toISOString(),
        });
        hub.sse.publish('aliases_updated', { aliases: hub.store.listAliases() });
        sendJson(res, 200, { ok: true, alias: record });
        return;
      }

      if (method === 'DELETE' && subPath === '/aliases') {
        const key = parsedUrl.searchParams.get('key')?.trim() ?? '';
        const deleted = key ? hub.store.deleteAlias(key) : false;
        if (deleted) hub.sse.publish('aliases_updated', { aliases: hub.store.listAliases() });
        sendJson(res, deleted ? 200 : 404, { ok: deleted });
        return;
      }

      if ((method === 'GET' || method === 'PATCH') && subPath === '/tool-learning') {
        const key = parsedUrl.searchParams.get('key') ?? undefined;
        if (method === 'PATCH') await hub.learning.change(await readJsonBody(req));
        sendJson(res, 200, { ok: true, ...await hub.learning.report(key) });
        return;
      }

      if ((method === 'GET' || method === 'PATCH') && subPath === '/social') {
        if (method === 'PATCH') hub.social.review(await readJsonBody(req));
        sendJson(res, 200, { ok: true, groups: hub.social.list() });
        return;
      }

      if ((method === 'GET' || method === 'PATCH') && subPath === '/search') {
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const snapshot=hub.search.settings();
          if (body.revision!==snapshot.revision || (body.bindings && (!Array.isArray(body.bindings) ||
              body.bindings.some((row    )=>!snapshot.rows.some(r=>r.bindingKey===row?.bindingKey))))) {
            sendJson(res,409,{ok:false,error:'会话或授权已变化，请放弃旧修改并刷新后重试。'});
            return;
          }
          const updates = hub.store.saveSearchSettings(body.config,body.bindings);
          hub.search.cancel();
          for (const binding of updates) hub.sse.publish('binding_updated',{binding},binding.sessionId);
        }
        sendJson(res,200,{ok:true,...hub.search.settings()});
        return;
      }

      // ---------- Vision, translations and voice. No credentials in bootstrap/SSE. ----------
      if ((method === 'GET' || method === 'PATCH') && subPath === '/multimodal') {
        const body = method === 'PATCH' ? await readJsonBody(req) : undefined;
        const catalog = await hub.dshModels.catalog();
        if (method === 'PATCH') {
          const groups = hub.store.listBindings().filter(b => b.conversationType === 'group' && b.platform === 'qq_official');
          const config = parseMediaConfig(hub.store.getMediaConfig(), body , groups.map(b => b.bindingKey));
          validateRoutes(config, catalog);
          hub.cancelMediaRequests();
          hub.store.saveMediaConfig(config);
          hub.sse.publish('settings_updated', { settings: hub.store.getSettings() });
        }
        sendJson(res, 200, { ok: true, config: publicMediaConfig(hub.store.getMediaConfig()), catalog,
          stats: { ...hub.stickers.stats, daily: hub.store.recognitionReport() } });
        return;
      }

      // ---------- Sticker Library & Media Assets ----------
      if (method === 'POST' && subPath === '/stickers') {
        const body = await readJsonBody(req);
        const buf = Buffer.from(String(body.dataBase64 ?? '').replace(/^data:[^;]+;base64,/, ''), 'base64');
        const result = await hub.stickers.upload(buf, body.tags ?? body.tag);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      const suggestion = subPath.match(/^\/stickers\/([^/]+)\/suggest$/);
      if (method === 'POST' && suggestion) {
        sendJson(res, 200, { ok: true, tags: await hub.stickers.suggest(decodeURIComponent(suggestion[1])) });
        return;
      }

      const stickerDeleteMatch = subPath.match(/^\/stickers\/([^/]+)$/);
      if (method === 'PATCH' && stickerDeleteMatch) {
        const sticker = hub.stickers.edit(decodeURIComponent(stickerDeleteMatch[1]), await readJsonBody(req));
        sendJson(res, 200, { ok: true, sticker });
        return;
      }
      if (method === 'DELETE' && stickerDeleteMatch) {
        const stickerId = decodeURIComponent(stickerDeleteMatch[1]);
        const deleted = hub.store.deleteSticker(stickerId);
        if (deleted) hub.sse.publish('stickers_updated', { deletedStickerId: stickerId });
        sendJson(res, deleted ? 200 : 404, { ok: deleted });
        return;
      }

      const assetMatch = subPath.match(/^\/assets\/(media|stickers)\/([^/]+)$/);
      if (method === 'GET' && assetMatch) {
        const bucket = assetMatch[1]                        ;
        const fileName = decodeURIComponent(assetMatch[2]);
        const resolved = hub.media.resolveAssetFile(bucket, fileName);
        if (!resolved) {
          sendJson(res, 404, { ok: false, error: '资源不存在' });
          return;
        }
        res.writeHead(200, {
          'Content-Type': resolved.mimeType,
          'Cache-Control': 'private, max-age=3600',
        });
        createReadStream(resolved.path).pipe(res);
        return;
      }

      // ---------- ③ Proactive Outbox Controls ----------
      if (method === 'POST' && subPath === '/outbox/enqueue') {
        const body = await readJsonBody(req);
        const bridge = hub.resolveBridge();
        if (!bridge) {
          sendJson(res, 503, { ok: false, error: 'psyche-core 桥接未连接' });
          return;
        }
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
        const text = String(body.text ?? '').trim();
        if (!text) {
          sendJson(res, 400, { ok: false, error: '主动搭话内容不能为空' });
          return;
        }
        const binding = sessionId ? hub.store.getBindingBySessionId(sessionId) : null;
        const audienceId =
          String(body.audienceId ?? '').trim() ||
          (binding
            ? bindingAudience(binding)
            : `session:${sessionId || 'default'}`);
        const receipt = bridge.enqueueProactiveTest({
          audienceId,
          targetSessionId: sessionId || null,
          text,
          producerKind: String(body.producerKind ?? 'manual_im_trigger'),
        });
        const flushed = body.flushNow === false ? 0 : await bridge.flushOutbox();
        sendJson(res, 200, { ok: true, receipt, flushed });
        return;
      }

      if (method === 'POST' && subPath === '/outbox/flush') {
        const bridge = hub.resolveBridge();
        if (!bridge) {
          sendJson(res, 503, { ok: false, error: 'psyche-core 桥接未连接' });
          return;
        }
        const flushed = await bridge.flushOutbox();
        sendJson(res, 200, { ok: true, flushed });
        return;
      }

      if (method === 'POST' && subPath === '/outbox/withdraw') {
        const body = await readJsonBody(req);
        const bridge = hub.resolveBridge();
        const messageId = String(body.messageId ?? '').trim();
        if (!bridge || !messageId) {
          sendJson(res, 400, { ok: false, error: '缺少 messageId 或 psyche-core 未连接' });
          return;
        }
        const withdrawn = bridge.withdrawOutbox(messageId);
        hub.sse.publish('outbox_updated', { messageId, withdrawn });
        sendJson(res, 200, { ok: withdrawn });
        return;
      }

      // ---------- Global Settings ----------
      if (method === 'PATCH' && subPath === '/settings') {
        const body = await readJsonBody(req);
        const patch                          = {};
        if (typeof body.globalEnabled === 'boolean') patch.globalEnabled = body.globalEnabled;
        if (typeof body.globalDryRun === 'boolean') patch.globalDryRun = body.globalDryRun;
        if (typeof body.defaultSyncDshToQq === 'boolean') patch.defaultSyncDshToQq = body.defaultSyncDshToQq;
        if ('ttsEnabled' in body || 'ttsEndpointUrl' in body || 'ttsVoice' in body) {
          const legacy = {
            ...('ttsEnabled' in body ? { speechEnabled: body.ttsEnabled } : {}),
            ...('ttsEndpointUrl' in body ? { speechUrl: body.ttsEndpointUrl } : {}),
            ...('ttsVoice' in body ? { voice: body.ttsVoice } : {}),
          };
          hub.store.saveMediaConfig(parseMediaConfig(hub.store.getMediaConfig(), legacy, []));
        }
        hub.cancelMediaRequests();
        const settings = hub.store.updateSettings(patch       );
        hub.sse.publish('settings_updated', { settings });
        sendJson(res, 200, { ok: true, settings });
        return;
      }

      sendJson(res, 404, { ok: false, error: `未知路由: ${method} ${subPath}` });
    } catch (err     ) {
      const status = Number(err?.statusCode) || 500;
      sendJson(res, status, {
        ok: false,
        error: err instanceof Error ? err.message : String(err ?? 'Internal Error'),
      });
    }
  };
}


//# sourceURL=api\http-routes.ts