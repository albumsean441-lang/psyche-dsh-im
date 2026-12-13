#!/usr/bin/env node
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = join(ROOT, 'src');
const OUT_DIR = join(ROOT, 'lib');

function collectTsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'client') continue;
      results.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      results.push(full);
    }
  }
  return results;
}

function rewriteRelativeTsImports(code) {
  return code.replace(
    /(\b(?:from|import)\s*\(?\s*['"])(\.{1,2}\/[^'"]+)\.ts(['"]\s*\)?)/g,
    '$1$2.js$3',
  );
}

for (const entry of ['host.js', 'types.js', 'state-store.js', 'transports', 'hub', 'api']) {
  rmSync(join(OUT_DIR, entry), { recursive: true, force: true });
}

const files = collectTsFiles(SRC_DIR);
let builtCount = 0;
for (const srcPath of files) {
  const relFromSrc = relative(SRC_DIR, srcPath);
  const outPath = join(OUT_DIR, relFromSrc.replace(/\.ts$/, '.js'));
  const raw = readFileSync(srcPath, 'utf8');
  const stripped = stripTypeScriptTypes(raw, { mode: 'strip', sourceUrl: relFromSrc });
  const rewritten = rewriteRelativeTsImports(stripped);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, rewritten, 'utf8');
  builtCount += 1;
}

process.stdout.write(`[dsh-companion-im:build-host] Emitted ${builtCount} ESM files into lib/\n`);
