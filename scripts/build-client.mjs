#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY_FILE = resolve(ROOT_DIR, 'src', 'client', 'index.ts');
const OUT_FILE = resolve(ROOT_DIR, 'lib', 'client.js');

if (!existsSync(ENTRY_FILE)) {
  throw new Error(`Missing client entry: ${ENTRY_FILE}`);
}

const result = await build({
  entryPoints: [ENTRY_FILE],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome100'],
  external: ['react', 'react-dom'],
  write: false,
  minify: process.env.NODE_ENV === 'production',
  legalComments: 'none',
});

const bundled = result.outputFiles?.[0]?.text;
if (!bundled) {
  throw new Error('esbuild produced no output for lib/client.js');
}

const wrapped = `window.__ModuleLoader__.load({
  id: "dsh-companion-im",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
${bundled}
    return module.exports;
  }
});
`;

await mkdir(dirname(OUT_FILE), { recursive: true });
await writeFile(OUT_FILE, wrapped, 'utf8');
process.stdout.write(`[dsh-companion-im:build-client] Built DSH client bundle at lib/client.js (${wrapped.length} bytes).\n`);
