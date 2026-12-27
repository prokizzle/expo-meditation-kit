import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FORBIDDEN_TERMS, OLD_TEACHER, checkBrand } from './check-brand.mjs';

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

test('a legacy bundle id is one hit with file and line', () =>
  withDir({ 'a.ts': 'const ok = 1;\nconst id = "com.feelingmindful.x";\n' }, (dir) => {
    const hits = checkBrand(dir);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].file, 'a.ts');
    assert.equal(hits[0].line, 2);
  }));

test('a clean directory has no hits', () =>
  withDir({ 'a.ts': 'export const createPlaybackManager = () => parts;\n' }, (dir) => {
    assert.deepEqual(checkBrand(dir), []);
  }));

test('every banned name is caught', () => {
  const samples = [
    'feelingmindful', 'FeelingMindful', 'becomingone', 'BecomingOne', OLD_TEACHER, OLD_TEACHER.toUpperCase(),
    'bo-playback', 'com.feelingmindful.app', 'Internal Family Systems', 'IFS', 'protector',
    'exile', 'firefighter', 'Self-energy',
  ];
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
    { 'node_modules/x/a.js': 'becomingone', 'dist/a.js': 'becomingone', '.git/x': 'becomingone' },
    (dir) => assert.deepEqual(checkBrand(dir), []),
  ));
