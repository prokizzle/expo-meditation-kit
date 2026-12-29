import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BANNED_NAMES_ENV, BANNED_NAMES_FILE, FORBIDDEN_TERMS, checkBrand, compact, loadBannedNames } from './check-brand.mjs';

/** A test-only banned name, so no real one appears here. */
const TEST_NAMES = ['zzalphazzbeta'];
const NO_NAMES = [];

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
    const hits = checkBrand(dir, { names: TEST_NAMES });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].file, 'a.ts');
    assert.equal(hits[0].line, 2);
    assert.equal(hits[0].term, 'banned name #1');
  }));

test('a clean directory has no hits', () =>
  withDir({ 'a.ts': 'export const createPlaybackManager = () => parts;\n' }, (dir) => {
    assert.deepEqual(checkBrand(dir, { names: NO_NAMES }), []);
    assert.deepEqual(checkBrand(dir, { names: TEST_NAMES }), []);
  }));

test('a banned name is caught in any case, spacing, camelCase or inside a longer word', () => {
  const samples = [
    'zzalphazzbeta',
    'ZZALPHAZZBETA',
    'ZzalphaZzbeta',
    'Zzalpha Zzbeta',
    'zzalpha-zzbeta',
    'com.zzalphazzbeta.app',
    'theZzalphaZzbetaApp',
    'zzalphazzbetalabs',
    'xzzalphazzbeta',
  ];
  for (const sample of samples) {
    withDir({ 'f.txt': `x ${sample} y\n` }, (dir) => {
      assert.equal(checkBrand(dir, { names: TEST_NAMES }).length, 1, `missed: ${sample}`);
    });
  }
});

test('a partial banned name is not a hit', () =>
  withDir({ 'f.txt': 'zzalpha zzbet zzbeta\n' }, (dir) => assert.deepEqual(checkBrand(dir, { names: TEST_NAMES }), [])));

test('the report labels a banned name by number, not by the name', () =>
  withDir({ 'f.txt': 'zzgamma\nZzalpha Zzbeta\n' }, (dir) => {
    const hits = checkBrand(dir, { names: ['zzdelta', 'Zz Gamma', 'zzalphazzbeta'] });
    assert.deepEqual(
      hits.map(({ line, term }) => [line, term]),
      [
        [1, 'banned name #2'],
        [2, 'banned name #3'],
      ],
    );
  }));

test('compact lowercases and drops non-alphanumerics', () => assert.equal(compact('Two Words-here.42'), 'twowordshere42'));

test('loadBannedNames reads the env var and the local file', () =>
  withDir({ [BANNED_NAMES_FILE]: '# comment\nZz Alpha\n\nzzbeta # trailing\n' }, (dir) => {
    const env = { [BANNED_NAMES_ENV]: 'zzgamma, ZZALPHA\nzzdelta' };
    assert.deepEqual(loadBannedNames(dir, env), ['zzgamma', 'zzalpha', 'zzdelta', 'zzbeta']);
  }));

test('loadBannedNames is empty without the env var or the file', () =>
  withDir({ 'a.ts': 'x\n' }, (dir) => assert.deepEqual(loadBannedNames(dir, {}), [])));

test('checkBrand reads the local list by default and skips the list file itself', () =>
  withDir({ [BANNED_NAMES_FILE]: 'zzalphazzbeta\n', 'a.ts': 'const id = "com.zzalphazzbeta.x";\n' }, (dir) => {
    const saved = process.env[BANNED_NAMES_ENV];
    delete process.env[BANNED_NAMES_ENV];
    try {
      const hits = checkBrand(dir);
      assert.equal(hits.length, 1);
      assert.equal(hits[0].file, 'a.ts');
    } finally {
      if (saved !== undefined) process.env[BANNED_NAMES_ENV] = saved;
    }
  }));

test('every plain-text pattern is caught', () => {
  const samples = ['bo-playback', 'Internal Family Systems', 'IFS', 'protector', 'exile', 'firefighter', 'Self-energy'];
  for (const sample of samples) {
    withDir({ 'f.txt': `x ${sample} y\n` }, (dir) => {
      assert.equal(checkBrand(dir, { names: NO_NAMES }).length, 1, `missed: ${sample}`);
    });
  }
  assert.ok(FORBIDDEN_TERMS.length > 0);
});

test('IFS terms match whole words only', () =>
  withDir(
    { 'f.ts': 'const protectorate = 1; const exiled = 2; const IFSX = 3; const parts = []; const notifs = 1;\n' },
    (dir) => assert.deepEqual(checkBrand(dir, { names: NO_NAMES }), []),
  ));

test('node_modules, build output and .git are skipped', () =>
  withDir(
    { 'node_modules/x/a.js': 'zzalphazzbeta IFS', 'dist/a.js': 'zzalphazzbeta IFS', '.git/x': 'zzalphazzbeta IFS' },
    (dir) => assert.deepEqual(checkBrand(dir, { names: TEST_NAMES }), []),
  ));
