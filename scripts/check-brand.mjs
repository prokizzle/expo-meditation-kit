#!/usr/bin/env node
// Brand gate: fails when a name from the extraction's Global Constraints shows up in the tree.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The previous app's teacher name, stored reversed so the published gate does not spell it out. */
export const OLD_TEACHER = 'sknahs'.split('').reverse().join('');

/** Each term: a label for the report and a pattern. IFS terms match whole words only. */
export const FORBIDDEN_TERMS = [
  { label: 'feelingmindful', pattern: /feelingmindful/i },
  { label: 'becomingone', pattern: /becomingone/i },
  { label: 'old teacher name', pattern: new RegExp(OLD_TEACHER, 'i') },
  { label: 'bo- storage key', pattern: /(?<![A-Za-z0-9])bo-[a-z0-9]/ },
  { label: 'IFS: Internal Family Systems', pattern: /\bInternal Family Systems\b/i },
  { label: 'IFS', pattern: /\bIFS\b/ },
  { label: 'IFS: protector', pattern: /\bprotectors?\b/i },
  { label: 'IFS: exile', pattern: /\bexiles?\b/i },
  { label: 'IFS: firefighter', pattern: /\bfirefighters?\b/i },
  { label: 'IFS: Self-energy', pattern: /\bSelf-energy\b/i },
];

/** Folders that are not source: dependencies, build output, generated project files, tooling state. */
const SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'Derived', 'Pods', '.superpowers', '.opencode', '.gradle', '.expo']);
/** The gate and its test must spell the banned names out. */
const SELF_FILES = new Set(['scripts/check-brand.mjs', 'scripts/check-brand.test.mjs']);
/** The plan and spec record the history decisions and name the old app, so they are not scanned. */
const HISTORY_DIR = 'docs/superpowers/';

function walk(root, dir = root) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) out.push(...walk(root, full));
    else if (info.isFile()) out.push(relative(root, full).split(sep).join('/'));
  }
  return out;
}

function listFiles(root) {
  let raw;
  try {
    raw = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return walk(root);
  }
  return raw
    .split('\0')
    .filter(Boolean)
    .filter((f) => existsSync(join(root, f)) && !f.split('/').some((part) => SKIPPED_DIRS.has(part)));
}

/** Every forbidden name in `root`, as `{ file, line, term, text }`. */
export function checkBrand(root) {
  const hits = [];
  for (const file of listFiles(root)) {
    if (SELF_FILES.has(file) || file.startsWith(HISTORY_DIR)) continue;
    const buf = readFileSync(join(root, file));
    if (buf.includes(0)) continue;
    buf
      .toString('utf8')
      .split('\n')
      .forEach((text, index) => {
        for (const { label, pattern } of FORBIDDEN_TERMS) {
          if (pattern.test(text)) hits.push({ file, line: index + 1, term: label, text: text.trim().slice(0, 160) });
        }
      });
  }
  return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? process.cwd();
  const hits = checkBrand(root);
  for (const h of hits) console.error(`${h.file}:${h.line}: ${h.term}: ${h.text}`);
  if (hits.length > 0) {
    console.error(`\ncheck:brand failed: ${hits.length} forbidden name(s).`);
    process.exit(1);
  }
  console.log('check:brand: clean');
}
