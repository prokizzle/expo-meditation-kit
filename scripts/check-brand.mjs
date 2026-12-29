#!/usr/bin/env node
// Brand gate: fails when a banned name shows up in the tree.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Banned names, stored only as sha256 hex digests of the lowercase name, so the published gate
 * does not spell them out. To add one: `printf %s name | shasum -a 256`.
 */
export const BANNED_HASHES = [
  { label: 'banned name #1', hash: '127b42b9b4efccc0ee029b2652b50533fc5775e5b4b1edf6feaf674ee1a0611f' },
  { label: 'banned name #2', hash: '18b5afbdd905c5b931e6fd307ab7e6ee9e5661395da54f618dd6aac8d90a727b' },
  { label: 'banned name #3', hash: '70fb04239071a4d0d09579d3ec1aa6388b69aa0e566d7616b5ba2d95e38b1461' },
];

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

/** How many adjacent words are joined, so `Two Words`, `TwoWords` and `two.words` all match `twowords`. */
const MAX_JOINED_WORDS = 3;

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** Lowercase words of `text` (split on non-alphanumerics and camelCase), plus joins of adjacent words. */
export function candidateTokens(text) {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  const tokens = new Set();
  for (let i = 0; i < words.length; i++) {
    let joined = '';
    for (let j = i; j < Math.min(words.length, i + MAX_JOINED_WORDS); j++) {
      joined += words[j];
      tokens.add(joined);
    }
  }
  return tokens;
}

function hashedHits(text, hashes) {
  const digests = new Set([...candidateTokens(text)].map(sha256));
  return hashes.filter(({ hash }) => digests.has(hash)).map(({ label }) => label);
}

/** Folders that are not source: dependencies, build output, generated project files, tooling state. */
const SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'Derived', 'Pods', '.superpowers', '.opencode', '.gradle', '.expo']);
/** The gate and its test spell out the plain-text patterns. */
const SELF_FILES = new Set(['scripts/check-brand.mjs', 'scripts/check-brand.test.mjs']);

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
 * `options.hashes` replaces the banned-name digests (tests use it).
 */
export function checkBrand(root, { hashes = BANNED_HASHES } = {}) {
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
          ...hashedHits(text, hashes),
          ...FORBIDDEN_TERMS.filter(({ pattern }) => pattern.test(text)).map(({ label }) => label),
        ];
        for (const term of terms) hits.push({ file, line: index + 1, term, text: text.trim().slice(0, 160) });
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
