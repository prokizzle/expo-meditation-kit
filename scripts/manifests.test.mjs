import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEP_FIELDS = ['dependencies', 'peerDependencies', 'devDependencies', 'optionalDependencies'];

function readManifest(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function workspaceManifests() {
  return ['packages', 'apps'].flatMap((group) =>
    readdirSync(join(ROOT, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(ROOT, group, entry.name, 'package.json'))
      .map((path) => ({ path, manifest: readManifest(path) })),
  );
}

const manifests = workspaceManifests();
const localVersions = new Map(
  manifests
    .filter(({ manifest }) => manifest.name.startsWith('@prokizzle/'))
    .map(({ manifest }) => [manifest.name, manifest.version]),
);

test('finds all five published packages', () => {
  assert.equal(localVersions.size, 5);
});

// Changesets leaves "*" ranges untouched on release, so a published package
// with "*" would accept any future (possibly breaking 0.x) sibling version.
test('no workspace manifest uses a "*" range', () => {
  const offenders = manifests.flatMap(({ path, manifest }) =>
    DEP_FIELDS.flatMap((field) =>
      Object.entries(manifest[field] ?? {})
        .filter(([, range]) => range.trim() === '*' || range.trim() === '')
        .map(([name]) => `${path} ${field}.${name}`),
    ),
  );
  assert.deepEqual(offenders, []);
});

test('sibling ranges are caret ranges on the sibling current version', () => {
  const offenders = manifests.flatMap(({ path, manifest }) =>
    DEP_FIELDS.flatMap((field) =>
      Object.entries(manifest[field] ?? {})
        .filter(([name]) => localVersions.has(name))
        .filter(([name, range]) => range !== `^${localVersions.get(name)}`)
        .map(([name, range]) => `${path} ${field}.${name}=${range}`),
    ),
  );
  assert.deepEqual(offenders, []);
});
