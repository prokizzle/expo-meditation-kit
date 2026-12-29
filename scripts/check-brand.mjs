#!/usr/bin/env node
// Brand gate: fails when a banned name shows up in the tree.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Banned names are not kept in this public tree. The gate reads them, when present, from
 * `BRAND_BANNED_NAMES` (comma- or newline-separated; CI sets it from a repository secret) and from
 * a gitignored `.brand-banned` file at the root (one name per line, `#` starts a comment).
 * Without either, only the generic patterns below run.
 */
export const BANNED_NAMES_ENV = 'BRAND_BANNED_NAMES';
export const BANNED_NAMES_FILE = '.brand-banned';

/** Generic patterns with no private meaning, kept in plain text. IFS terms match whole words only. */
export const FORBIDDEN_TERMS = [
  { label: 'bo- storage key', pattern: /(?<![A-Za-z0-9])bo-[a-z0-9]/ },
  { label: 'IFS: Internal Family Systems', pattern: /\bInternal Family Systems\b/i },
  { label: 'IFS', pattern: /\bIFS\b/ },
  { label: 'IFS: protector', pattern: /\bprotectors?\b/i },
  { label: 'IFS: exile', pattern: /\bexiles?\b/i },
  { label: 'IFS: firefighter', pattern: /\bfirefighters?\b/i },
  { label: 'IFS: Self-energy', pattern: /\bSelf-energy\b/i },
];

/** Lowercase `text` with every non-alphanumeric removed, so `Two Words`, `TwoWords` and `two.words` all read `twowords`. */
export function compact(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function splitNames(raw) {
  return raw
    .split(/[,\n]/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean);
}

/** The banned names from the env var and the local file, compacted and de-duplicated. */
export function loadBannedNames(root, env = process.env) {
  const names = splitNames(env[BANNED_NAMES_ENV] ?? '');
  const file = join(root, BANNED_NAMES_FILE);
  if (existsSync(file)) names.push(...splitNames(readFileSync(file, 'utf8')));
  return [...new Set(names.map(compact).filter(Boolean))];
}

/** Indexes of the banned names found anywhere in `text`, ignoring case, spacing and punctuation. */
function nameHits(text, names) {
  const flat = compact(text);
  return names.flatMap((name, i) => (flat.includes(name) ? [i] : []));
}

/** Folders that are not source: dependencies, build output, generated project files, tooling state. */
const SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'Derived', 'Pods', '.superpowers', '.opencode', '.gradle', '.expo']);
/** The gate and its test spell out the plain-text patterns; the local list spells out the names. */
const SELF_FILES = new Set(['scripts/check-brand.mjs', 'scripts/check-brand.test.mjs', BANNED_NAMES_FILE]);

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

/**
 * Every forbidden name in `root`, as `{ file, line, term, text }`.
 * `options.names` replaces the list from `loadBannedNames` (tests use it). Hits on a banned name
 * are labelled `banned name #N`, so the report does not repeat the name.
 */
export function checkBrand(root, { names = loadBannedNames(root) } = {}) {
  const banned = names.map(compact).filter(Boolean);
  const hits = [];
  for (const file of listFiles(root)) {
    if (SELF_FILES.has(file)) continue;
    const buf = readFileSync(join(root, file));
    if (buf.includes(0)) continue;
    buf
      .toString('utf8')
      .split('\n')
      .forEach((text, index) => {
        const terms = [
          ...nameHits(text, banned).map((i) => `banned name #${i + 1}`),
          ...FORBIDDEN_TERMS.filter(({ pattern }) => pattern.test(text)).map(({ label }) => label),
        ];
        for (const term of terms) hits.push({ file, line: index + 1, term, text: text.trim().slice(0, 160) });
      });
  }
  return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? process.cwd();
  const names = loadBannedNames(root);
  if (names.length === 0) {
    console.warn(`check:brand: no banned-name list (set ${BANNED_NAMES_ENV} or add ${BANNED_NAMES_FILE}); generic patterns only.`);
  }
  const hits = checkBrand(root, { names });
  for (const h of hits) console.error(`${h.file}:${h.line}: ${h.term}: ${h.text}`);
  if (hits.length > 0) {
    console.error(`\ncheck:brand failed: ${hits.length} forbidden name(s).`);
    process.exit(1);
  }
  console.log('check:brand: clean');
}
