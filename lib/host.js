/**
 * Cordis 4 Host Plugin Entry Point for `dsh-companion-im`.
 *
 * Mounts:
 *   - `CompanionImStateStore` + `CompanionMediaPipeline` + `CompanionSseBus` + `CompanionSessionHub`
 *   - Same-origin `/api/companion-im` HTTP + SSE routes on DSH `ctx.webServer` (`auth: 'required'`)
 *   - `ctx.on('session/event', ...)` listener for bidirectional DSH Web <-> QQ sync
 *   - Dynamic attachment to `dsh-companion-lab` (`psycheCompanion` service or global symbol)
 */

import { homedir } from 'node:os';
import { admitRoute } from './route-admission.js';
import { join } from 'node:path';
import { createCompanionImHttpHandler } from './api/http-routes.js';
import { CompanionSessionHub,                         } from './hub/session-hub.js';
import { CompanionSseBus } from './hub/sse-bus.js';
import { CompanionImStateStore } from './state-store.js';
import { CompanionMediaPipeline } from './transports/media-pipeline.js';
                                                          

export const name = 'dsh-companion-im';

function safeGet(ctx     , key        )      {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') return ctx.get(key);
  return ctx[key];
}

const GLOBAL_HUB_SYMBOL = Symbol.for('dsh.companion.im.hub.v1');

export function getCompanionImHub()                             {
  return ((globalThis                                )[GLOBAL_HUB_SYMBOL]                                   ) ?? null;
}

function resolvePluginConfig(raw                          = {})                          {
  const defaultHome = join(homedir(), '.dsh', 'companion-im');
  const dataDir =
    typeof raw.dataDir === 'string' && raw.dataDir.trim() ? raw.dataDir.trim() : defaultHome;
  const workspaceDir =
    typeof raw.workspaceDir === 'string' && raw.workspaceDir.trim()
      ? raw.workspaceDir.trim()
      : join(dataDir, 'workspace');
  const ownerPresetId =
    typeof raw.ownerPresetId === 'string' && raw.ownerPresetId.trim()
      ? raw.ownerPresetId.trim()
      : 'companion-owner-private';
  const socialPresetId =
    typeof raw.socialPresetId === 'string' && raw.socialPresetId.trim()
      ? raw.socialPresetId.trim()
      : 'companion-social';
  return { dataDir, workspaceDir, ownerPresetId, socialPresetId };
}

export function apply(ctx                                          , rawConfig                          = {})                      {
  const logger = typeof ctx.logger === 'function' ? ctx.logger('dsh-companion-im') : console;
  const config = resolvePluginConfig(rawConfig);
  const store = new CompanionImStateStore(config.dataDir);
  const media = new CompanionMediaPipeline(store, fetch, message => logger.warn?.(message));
  const sse = new CompanionSseBus();
  const hub = new CompanionSessionHub({
    config,
    store,
    media,
    sse,
    dshCtx: ctx,
    logger,
  });

  (globalThis                                )[GLOBAL_HUB_SYMBOL] = hub;

  const cleanups                    = [];

  // Subscribe to DSH session events for bidirectional sync + real-time UI updates
  if (typeof ctx.on === 'function') {
    const offSession = ctx.on('session/event', (session     , event     ) => {
      hub.onSessionEvent(session, event);
    });
    if (typeof offSession === 'function') cleanups.push(offSession);

    const offDispatch = ctx.on('tools/execute', (exec     , next                    ) =>
      hub.learning.around(exec, () => hub.toolImages.around(exec, next)), { global: true });
    if (typeof offDispatch === 'function') cleanups.push(offDispatch);
    const offResult = ctx.on('tools/result', (exec     , result     ) => {
      hub.learning.settle(exec, result);
    }, { global: true });
    if (typeof offResult === 'function') cleanups.push(offResult);

    // Re-attempt bridge attachment whenever a Cordis service (such as `psycheCompanion`) becomes available
    const offService = ctx.on('internal/service', (serviceName        ) => {
      if (serviceName === 'psycheCompanion') {
        hub.attachBridgeIfReady();
      }
    });
    if (typeof offService === 'function') cleanups.push(offService);
  }

  const mountTools = (context     ) => {
    const tools = safeGet(context, 'tools');
    hub.social.mount(tools);
    hub.search.mount(tools);
  };
  mountTools(ctx);
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], (subCtx     ) => { mountTools(subCtx); });
  }

  // Register same-origin HTTP + SSE routes on DSH `ctx.webServer`
  const httpHandler = createCompanionImHttpHandler(hub);
  let webMounted = false;
  const mountWebRoutes = (webServer     ) => {
    if (webMounted || !webServer || typeof webServer.register !== 'function') return;
    webMounted = true;
    const unregister = webServer.register({
      kind: 'prefix',
      path: '/api/companion-im',
      auth: 'required',
      handler: (req     , res     , peer          ) => {
        if (admitRoute(req, res, peer, () => safeGet(ctx, 'connection'))) return httpHandler(req, res);
      },
    });
    if (typeof unregister === 'function') cleanups.push(unregister);
    logger.info?.('[dsh-companion-im] mounted same-origin HTTP/SSE routes at /api/companion-im');
  };

  const initialWebServer = safeGet(ctx, 'webServer');
  if (initialWebServer) {
    mountWebRoutes(initialWebServer);
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (subCtx     ) => {
      const ws = safeGet(subCtx, 'webServer');
      if (ws) mountWebRoutes(ws);
    });
  }

  // Also attempt deferred injection of `psycheCompanion` if Cordis mounts `dsh-companion-lab` later
  if (typeof ctx.inject === 'function') {
    ctx.inject(['psycheCompanion'], () => {
      hub.attachBridgeIfReady();
    });
  }

  // Auto-start enabled QQ bots asynchronously without blocking DSH startup
  void hub.autoStartEnabledBots().catch((err) => {
    logger.warn?.('[dsh-companion-im] auto-start error:', err);
  });

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => async () => {
      for (const stop of cleanups) {
        try {
          stop();
        } catch {
          // ignore cleanup errors
        }
      }
      if ((globalThis                                )[GLOBAL_HUB_SYMBOL] === hub) {
        delete (globalThis                                )[GLOBAL_HUB_SYMBOL];
      }
      await hub.dispose();
    });
  }

  return hub;
}


//# sourceURL=host.ts