import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import ReactDOMServer from 'react-dom/server';

const ROOT_DIR = resolve(import.meta.dirname, '..');

test('host version ranges and the installable bundle agree in the IM package and lockfile', () => {
  const read = (path: string) => JSON.parse(readFileSync(resolve(ROOT_DIR, path), 'utf8'));
  const pkg = read('package.json');
  const root = read('package-lock.json').packages[''];
  assert.equal(root.version, pkg.version);
  assert.equal(root.engines.dsh, pkg.engines.dsh);
  assert.match(pkg.engines.dsh, /\b0\.3\.0-rc\.2\b/);
  for (const tested of ['0.4.0-rc.2', '0.4.1-alpha.1']) {
    assert.ok(pkg.engines.dsh.split(' || ').includes(tested));
  }
  assert.match(pkg.engines.dsh, /\b0\.2\.2-rc\.5\b/);
  assert.deepEqual(root.peerDependencies, pkg.peerDependencies);
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-base'], pkg.engines.dsh);
  assert.equal(pkg.dependencies['@deepseek-ai/dsh-base'], undefined);
  assert.ok(readFileSync(resolve(ROOT_DIR, pkg.dsh.bundle.patch), 'utf8').includes('name: ' + pkg.name));
});

test('lib/client.js loads via DSH __ModuleLoader__, registers all 6 slots cleanly, and SSR-renders every component', () => {
  const bundleSource = readFileSync(resolve(ROOT_DIR, 'lib', 'client.js'), 'utf8');
  const registration: { value?: { id: string; exports: any } } = {};

  const sandbox: Record<string, any> = {
    window: {
      __ModuleLoader__: {
        load(spec: { id: string; factory: (req: (name: string) => any) => any }) {
          const exports = spec.factory((dep: string) => {
            if (dep === 'react') return React;
            if (dep === 'react-dom') return ReactDOMServer;
            throw new Error(`Unexpected external dependency: ${dep}`);
          });
          registration.value = { id: spec.id, exports };
        },
      },
    },
    console,
    setTimeout,
    clearTimeout,
  };

  vm.runInNewContext(bundleSource, sandbox);
  const registeredModule = registration.value;
  assert.ok(registeredModule, 'Client bundle must invoke window.__ModuleLoader__.load');
  assert.equal(registeredModule!.id, 'dsh-companion-im');

  const mod = registeredModule!.exports;
  assert.equal(typeof mod.apply, 'function');
  assert.deepEqual([...mod.inject], ['slots']);

  // Strict Cordis 4 client mock verifying all 6 slots + sidebarRightTabs
  const registeredSlots = new Map<string, { meta: any; component: any }>();
  const registeredRightTabs: any[] = [];
  const effectCleanups: Array<() => void> = [];

  const slotsService = {
    inject(slotName: string, fn: () => any) {
      return fn();
    },
    register(meta: any, component: any) {
      const key = `${meta.name}:${meta.id ?? meta.key ?? ''}`;
      registeredSlots.set(key, { meta, component });
      return () => registeredSlots.delete(key);
    },
  };

  const rightTabsService = {
    register(def: any) {
      registeredRightTabs.push(def);
      return () => {};
    },
  };

  const allowedDirectProps = new Set(['get', 'effect', 'inject', ...mod.inject]);
  const rawMockCtx = {
    get(svc: string) {
      if (svc === 'slots') return slotsService;
      if (svc === 'sidebarRightTabs') return rightTabsService;
      if (svc === 'sidebarRight') return { openTab: () => {} };
      return undefined;
    },
    inject(deps: readonly string[], fn: (sub: any) => void) {
      fn(rawMockCtx);
    },
    effect(fn: () => (() => void) | void) {
      const stop = fn();
      if (typeof stop === 'function') effectCleanups.push(stop);
    },
  };
  const mockCtx = new Proxy(rawMockCtx, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && !allowedDirectProps.has(prop)) {
        throw new Error(`cannot get property "${prop}" without inject`);
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  mod.apply(mockCtx);

  // Verify all 6 DSH slots + right sidebar tab definition are registered
  assert.ok(registeredSlots.has('sidebar.session.row.leading:dsh-companion-im-row-badge'));
  assert.ok(registeredSlots.has('conversation.session.header.actions:dsh-companion-im-header'));
  assert.ok(registeredSlots.has('conversation.chat.turnTail:dsh-companion-im-turn-tail'));
  assert.ok(registeredSlots.has('conversation.input.dock:dsh-companion-im-input-dock'));
  assert.ok(registeredSlots.has('sidebar.right.pane.tab:dsh-companion-im'));
  assert.ok(registeredSlots.has('sidebar.panellist:companion-im'));
  assert.ok(registeredSlots.has('main:companion-im'));

  assert.equal(registeredRightTabs.length, 1);
  assert.equal(registeredRightTabs[0].id, 'dsh-companion-im');
  assert.equal(registeredRightTabs[0].kind, 'companion-im');
  assert.equal(registeredRightTabs[0].keepMounted, true);
  assert.equal(typeof registeredRightTabs[0].guide?.title, 'function');

  // SSR render every registered slot component to verify zero runtime React crashes
  const headerHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(registeredSlots.get('conversation.session.header.actions:dsh-companion-im-header')!.component, {
      sessionId: 'sess_ssr_1',
    }),
  );
  assert.ok(headerHtml.includes('伴侣 IM'));

  const rightPaneHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(registeredSlots.get('sidebar.right.pane.tab:dsh-companion-im')!.component, {
      sessionId: 'sess_ssr_1',
    }),
  );
  assert.ok(rightPaneHtml.includes('会话伴侣 IM'));
  assert.ok(rightPaneHtml.includes('气泡聊天'));
  assert.ok(rightPaneHtml.includes('情绪与 Outbox'));

  const workbenchHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(registeredSlots.get('main:companion-im')!.component, {}),
  );
  assert.ok(workbenchHtml.includes('伴侣 IM · QQ 官方接入与会话中枢'));
  assert.ok(workbenchHtml.includes('多模态'));
  assert.ok(workbenchHtml.includes('社会学习'));

  const iconHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(registeredSlots.get('sidebar.panellist:companion-im')!.component, { size: 18, active: true }),
  );
  assert.ok(iconHtml.includes('<svg'));

  // Verify clean effect teardown unregisters all slots
  for (const stop of effectCleanups) stop();
  assert.equal(registeredSlots.size, 0);
});
