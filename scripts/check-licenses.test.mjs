import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ALLOWED,
  EXCEPTIONS,
  FIRST_PARTY_LICENSES,
  NO_LICENSE,
  checkLockfiles,
  firstPartyPackages,
  isAllowedExpression,
  licenseOf,
  lockfilePackages,
  report,
  trackedLockfiles,
} from './check-licenses.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const lock = (packages) => JSON.stringify({ lockfileVersion: 3, packages });
const OWN = { '': { name: 'kit', license: 'AGPL-3.0-only' } };

describe('isAllowedExpression', () => {
  it('accepts a single allowed identifier', () => {
    assert.equal(isAllowedExpression('MIT'), true);
  });

  it('rejects copyleft identifiers, AGPL included, for third-party code', () => {
    assert.equal(isAllowedExpression('GPL-3.0-only'), false);
    assert.equal(isAllowedExpression('AGPL-3.0-only'), false);
    assert.equal(isAllowedExpression('LGPL-3.0-or-later'), false);
  });

  it('accepts an OR when either side is allowed and an AND only when both are', () => {
    assert.equal(isAllowedExpression('(BSD-3-Clause OR GPL-2.0)'), true);
    assert.equal(isAllowedExpression('MIT AND Apache-2.0'), true);
    assert.equal(isAllowedExpression('Apache-2.0 AND LGPL-3.0-or-later'), false);
  });

  it('respects parentheses', () => {
    assert.equal(isAllowedExpression('GPL-2.0 AND (MIT OR ISC)'), false);
    assert.equal(isAllowedExpression('(GPL-2.0 OR MIT) AND ISC'), true);
  });

  it('treats malformed expressions, WITH clauses and a missing license as not allowed', () => {
    for (const bad of ['(MIT', 'MIT OR', 'MIT OR OR ISC', 'OR MIT', 'GPL-2.0 WITH Classpath-exception-2.0', NO_LICENSE]) {
      assert.equal(isAllowedExpression(bad), false, bad);
    }
  });
});

describe('licenseOf', () => {
  it('reads the string, object and missing forms', () => {
    assert.equal(licenseOf({ license: ' MIT ' }), 'MIT');
    assert.equal(licenseOf({ license: { type: 'ISC' } }), 'ISC');
    assert.equal(licenseOf({}), NO_LICENSE);
    assert.equal(licenseOf({ license: '' }), NO_LICENSE);
  });
});

describe('lockfilePackages', () => {
  it('lists installed third-party packages and names nested ones, skipping links and workspaces', () => {
    const packages = lockfilePackages(
      lock({
        ...OWN,
        'packages/a': { name: '@me/a', version: '1.0.0', license: 'AGPL-3.0-only' },
        'node_modules/@me/a': { resolved: 'packages/a', link: true },
        'node_modules/x': { version: '1.0.0', license: 'MIT' },
        'node_modules/x/node_modules/@s/y': { version: '2.0.0', license: 'ISC', dev: true },
      }),
    );
    assert.deepEqual(packages, [
      { name: 'x', version: '1.0.0', license: 'MIT', dev: false },
      { name: '@s/y', version: '2.0.0', license: 'ISC', dev: true },
    ]);
  });

  it('refuses a v1 lockfile, a version newer than v3, and a lockfile with no packages map', () => {
    assert.throws(() => lockfilePackages(JSON.stringify({ lockfileVersion: 1, dependencies: {} })), /unsupported lockfileVersion 1/);
    assert.throws(() => lockfilePackages(JSON.stringify({ lockfileVersion: 4, packages: {} })), /unsupported lockfileVersion 4/);
    assert.throws(() => lockfilePackages(JSON.stringify({ lockfileVersion: 3 })), /no `packages` map/);
  });
});

describe('firstPartyPackages', () => {
  it('lists the root and every workspace by name, and no installed package', () => {
    const packages = firstPartyPackages(
      lock({
        ...OWN,
        'packages/a': { name: '@me/a', version: '1.0.0', license: 'AGPL-3.0-only' },
        'node_modules/@me/a': { resolved: 'packages/a', link: true },
        'node_modules/x': { version: '1.0.0', license: 'MIT' },
      }),
    );
    assert.deepEqual(packages, [
      { name: 'kit', version: '(unversioned)', license: 'AGPL-3.0-only', dev: false },
      { name: '@me/a', version: '1.0.0', license: 'AGPL-3.0-only', dev: false },
    ]);
  });
});

describe('checkLockfiles', () => {
  const exceptions = [{ name: /^mpl-tool$/, license: 'MPL-2.0', lockfiles: ['l'], reason: 'test' }];

  it('reports a third-party package outside the allowlist with its lockfile', () => {
    const { violations } = checkLockfiles(
      [{ label: 'l', text: lock({ ...OWN, 'node_modules/gpl-lib': { version: '1.2.3', license: 'GPL-3.0' } }) }],
      { exceptions },
    );
    assert.deepEqual(violations, [
      { lockfile: 'l', name: 'gpl-lib', version: '1.2.3', license: 'GPL-3.0', dev: false, firstParty: false },
    ]);
  });

  it('rejects a third-party AGPL package even though the kit itself is AGPL', () => {
    const { violations } = checkLockfiles(
      [{ label: 'l', text: lock({ ...OWN, 'node_modules/agpl-lib': { version: '1.0.0', license: 'AGPL-3.0-only' } }) }],
      { exceptions: [] },
    );
    assert.equal(violations.length, 1);
    assert.equal(violations[0].name, 'agpl-lib');
  });

  it('requires every first-party package to declare the kit license', () => {
    const { violations } = checkLockfiles(
      [
        {
          label: 'l',
          text: lock({
            ...OWN,
            'packages/ok': { name: '@me/ok', version: '1.0.0', license: 'AGPL-3.0-only' },
            'packages/mit': { name: '@me/mit', version: '1.0.0', license: 'MIT' },
            'packages/none': { name: '@me/none', version: '1.0.0' },
          }),
        },
      ],
      { exceptions: [] },
    );
    assert.deepEqual(
      violations.map(({ name, license, firstParty }) => ({ name, license, firstParty })),
      [
        { name: '@me/mit', license: 'MIT', firstParty: true },
        { name: '@me/none', license: NO_LICENSE, firstParty: true },
      ],
    );
  });

  it('accepts an exception only for the exact license and lockfile it was reviewed for', () => {
    const text = (license) => lock({ ...OWN, 'node_modules/mpl-tool': { version: '1.0.0', license } });
    const reviewed = checkLockfiles([{ label: 'l', text: text('MPL-2.0') }], { exceptions });
    assert.deepEqual(reviewed.violations, []);
    assert.deepEqual(reviewed.unusedExceptions, []);

    assert.equal(checkLockfiles([{ label: 'l', text: text('GPL-3.0') }], { exceptions }).violations.length, 1);
    assert.equal(checkLockfiles([{ label: 'other', text: text('MPL-2.0') }], { exceptions }).violations.length, 1);
  });

  it('returns exceptions nothing matched so they can be deleted', () => {
    const { unusedExceptions } = checkLockfiles([{ label: 'l', text: lock(OWN) }], { exceptions });
    assert.deepEqual(unusedExceptions, exceptions);
  });

  it('refuses an exception with no lockfile scope', () => {
    assert.throws(
      () => checkLockfiles([{ label: 'l', text: lock(OWN) }], { exceptions: [{ name: /x/, license: 'MPL-2.0' }] }),
      /must list the lockfiles/,
    );
  });

  it('names the lockfile when one cannot be read', () => {
    assert.throws(
      () => checkLockfiles([{ label: 'tools/x/package-lock.json', text: '{"lockfileVersion":1}' }], { exceptions: [] }),
      /^Error: tools\/x\/package-lock.json: unsupported lockfileVersion 1/,
    );
  });
});

describe('report', () => {
  const lockfiles = [{ label: 'package-lock.json' }];

  it('passes with a summary when nothing is outside the allowlist', () => {
    const out = report({ lockfiles, violations: [], unusedExceptions: [] });
    assert.equal(out.exitCode, 0);
    assert.match(out.stdout, /Licenses OK across 1 lockfiles: package-lock.json/);
    assert.equal(out.stderr, '');
  });

  it('fails and lists each violation on stderr', () => {
    const violations = [{ lockfile: 'l', name: 'gpl-lib', version: '1.0.0', license: 'GPL-3.0', dev: true, firstParty: false }];
    const out = report({ lockfiles, violations, unusedExceptions: [] });
    assert.equal(out.exitCode, 1);
    assert.match(out.stderr, /l: gpl-lib@1\.0\.0 — GPL-3\.0 \(dev\)/);
  });

  it('keeps stdout pure JSON in --json mode', () => {
    const out = report(
      { lockfiles, violations: [], unusedExceptions: [{ name: /^gone$/, license: 'MPL-2.0' }] },
      { json: true },
    );
    assert.deepEqual(JSON.parse(out.stdout), { violations: [], unusedExceptions: [{ name: '/^gone$/', license: 'MPL-2.0' }] });
    assert.match(out.stderr, /matched nothing/);
  });
});

describe('this repository', () => {
  const lockfiles = trackedLockfiles(ROOT);

  it('tracks the workspace and Biome lockfiles', () => {
    assert.deepEqual(
      lockfiles.map(({ label }) => label),
      ['package-lock.json', 'tools/biome/package-lock.json'],
    );
  });

  it('passes the gate with no stale exceptions', () => {
    const { violations, unusedExceptions } = checkLockfiles(lockfiles);
    assert.deepEqual(violations, []);
    assert.deepEqual(unusedExceptions, []);
  });

  it('allows only permissive licenses for third-party code and only AGPL-3.0-only for its own', () => {
    assert.equal(ALLOWED.has('AGPL-3.0-only'), false);
    assert.deepEqual([...FIRST_PARTY_LICENSES], ['AGPL-3.0-only']);
    for (const { reason, lockfiles: scope } of EXCEPTIONS) {
      assert.ok(reason.length > 20);
      assert.ok(scope.length > 0);
    }
  });
});
