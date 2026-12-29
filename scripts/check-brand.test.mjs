import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BANNED_HASHES, FORBIDDEN_TERMS, candidateTokens, checkBrand, sha256 } from './check-brand.mjs';

/** A test-only banned name, so no real one appears here. */
const TEST_HASHES = [{ label: 'test name', hash: sha256('zzalphazzbeta') }];

function withDir(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'brand-'));
  try {
    for (const [name, body] of Object.entries(files)) {
      const full = join(dir, name);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, body);
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a banned name in a bundle id is one hit with file and line', () =>
  withDir({ 'a.ts': 'const ok = 1;\nconst id = "com.zzalphazzbeta.x";\n' }, (dir) => {
    const hits = checkBrand(dir, { hashes: TEST_HASHES });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].file, 'a.ts');
    assert.equal(hits[0].line, 2);
    assert.equal(hits[0].term, 'test name');
  }));

test('a clean directory has no hits', () =>
  withDir({ 'a.ts': 'export const createPlaybackManager = () => parts;\n' }, (dir) => {
    assert.deepEqual(checkBrand(dir), []);
    assert.deepEqual(checkBrand(dir, { hashes: TEST_HASHES }), []);
  }));

test('a hashed name is caught in any case, spacing or camelCase', () => {
  const samples = ['zzalphazzbeta', 'ZZALPHAZZBETA', 'ZzalphaZzbeta', 'Zzalpha Zzbeta', 'zzalpha-zzbeta', 'com.zzalphazzbeta.app', 'theZzalphaZzbetaApp'];
  for (const sample of samples) {
    withDir({ 'f.txt': `x ${sample} y\n` }, (dir) => {
      assert.equal(checkBrand(dir, { hashes: TEST_HASHES }).length, 1, `missed: ${sample}`);
    });
  }
});

test('a hashed name does not match inside a longer word', () =>
  withDir({ 'f.txt': 'zzalphazzbetaz xzzalphazzbeta zzalpha\n' }, (dir) =>
    assert.deepEqual(checkBrand(dir, { hashes: TEST_HASHES }), []),
  ));

test('candidateTokens joins adjacent words', () => {
  const tokens = candidateTokens('Two Words-here');
  for (const t of ['two', 'words', 'here', 'twowords', 'wordshere', 'twowordshere']) assert.ok(tokens.has(t), t);
});

test('the shipped list holds only sha256 digests', () => {
  assert.ok(BANNED_HASHES.length > 0);
  for (const { label, hash } of BANNED_HASHES) {
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.match(label, /^banned name #\d+$/);
  }
});

test('every plain-text pattern is caught', () => {
  const samples = ['bo-playback', 'Internal Family Systems', 'IFS', 'protector', 'exile', 'firefighter', 'Self-energy'];
  for (const sample of samples) {
    withDir({ 'f.txt': `x ${sample} y\n` }, (dir) => {
      assert.equal(checkBrand(dir).length, 1, `missed: ${sample}`);
    });
  }
  assert.ok(FORBIDDEN_TERMS.length > 0);
});

test('IFS terms match whole words only', () =>
  withDir(
    { 'f.ts': 'const protectorate = 1; const exiled = 2; const IFSX = 3; const parts = []; const notifs = 1;\n' },
    (dir) => assert.deepEqual(checkBrand(dir), []),
  ));

test('node_modules, build output and .git are skipped', () =>
  withDir(
    { 'node_modules/x/a.js': 'zzalphazzbeta IFS', 'dist/a.js': 'zzalphazzbeta IFS', '.git/x': 'zzalphazzbeta IFS' },
    (dir) => assert.deepEqual(checkBrand(dir, { hashes: TEST_HASHES }), []),
  ));
