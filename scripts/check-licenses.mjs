#!/usr/bin/env node
/**
 * Fails when any npm package in a tracked lockfile declares a license outside the allowlist.
 *
 * The kit is AGPL-3.0-only and publishes its packages to npm, so every dependency has to carry
 * a license the project has reviewed. This reads every tracked `package-lock.json` (the
 * workspace's and the pinned Biome tool's) and checks the `license` npm recorded for each
 * entry. No install is needed, so it runs in milliseconds before `npm ci`.
 *
 * Two lists apply:
 *   - Third-party packages (everything under node_modules/) must match ALLOWED, a set of
 *     permissive SPDX identifiers. AGPL is NOT in it: the kit's own license is not a licence
 *     to pull copyleft code in from elsewhere.
 *   - First-party packages (the root and each workspace) must declare a license in
 *     FIRST_PARTY_LICENSES, so a new package cannot ship under the wrong license by accident.
 *
 * A third-party license outside ALLOWED can still be accepted, but only as a reviewed
 * EXCEPTION naming the package, the exact license string and the lockfiles it covers. If the
 * package later changes its license, the exception stops matching and the check fails again.
 *
 * Not covered: CocoaPods and Gradle dependencies of the native modules (the example app's
 * `ios/` and `android/` are generated at prebuild).
 *
 * Trust model: the lockfile's `license` field is taken as npm recorded it from the registry.
 * A hand-edited lockfile could lie, but a lockfile edit is part of the reviewed diff, just as
 * an edit to this file is. This guards against copyleft arriving by accident.
 *
 * USAGE
 *   node scripts/check-licenses.mjs         # exit 0 = every package allowed or excepted
 *   node scripts/check-licenses.mjs --json  # machine-readable violations and stale exceptions
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Permissive licenses whose only obligation is attribution. SPDX identifiers. */
export const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'Python-2.0',
  'Unlicense',
]);

/** The only license the kit's own packages (root and workspaces) may declare. */
export const FIRST_PARTY_LICENSES = new Set(['AGPL-3.0-only']);

/** Recorded when a lockfile entry has no `license` field at all. */
export const NO_LICENSE = 'NONE';

const WORKSPACE_LOCKFILE = 'package-lock.json';

/** Reviewed third-party packages outside ALLOWED. `license` must equal the lockfile string. */
export const EXCEPTIONS = [
  {
    name: /^lightningcss(-.+)?$/,
    license: 'MPL-2.0',
    lockfiles: [WORKSPACE_LOCKFILE],
    reason:
      'Build-time CSS compiler pulled in by Expo tooling for the example app. Not part of any published kit package, and used unmodified, so MPL file-level obligations do not arise.',
  },
  {
    name: /^spawndamnit$/,
    license: 'SEE LICENSE IN LICENSE',
    lockfiles: [WORKSPACE_LOCKFILE],
    reason:
      'Dev-only dependency of @changesets/cli. Its LICENSE file is the MIT text; the package.json just points at it instead of naming the SPDX identifier.',
  },
];

/**
 * Whether an SPDX expression is satisfied by the allowlist: OR needs one allowed side, AND
 * needs both, parentheses group. `WITH` exceptions and unknown tokens count as not allowed.
 */
export function isAllowedExpression(expression, allowed = ALLOWED) {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let position = 0;

  const parseTerm = () => {
    const token = tokens[position++];
    if (token === '(') {
      const value = parseOr();
      if (tokens[position++] !== ')') throw new Error(`Unbalanced parentheses in "${expression}"`);
      return value;
    }
    if (token === undefined || token === ')' || token === 'AND' || token === 'OR') {
      throw new Error(`Malformed license expression "${expression}"`);
    }
    return allowed.has(token);
  };
  const parseAnd = () => {
    let value = parseTerm();
    while (tokens[position] === 'AND') {
      position++;
      value = parseTerm() && value;
    }
    return value;
  };
  const parseOr = () => {
    let value = parseAnd();
    while (tokens[position] === 'OR') {
      position++;
      value = parseAnd() || value;
    }
    return value;
  };

  try {
    const value = parseOr();
    return position === tokens.length && value;
  } catch {
    return false;
  }
}

/** The license string npm recorded, normalised: object form to its `type`, absent to NONE. */
export function licenseOf(entry) {
  const { license } = entry;
  if (typeof license === 'string' && license.trim().length > 0) return license.trim();
  if (license && typeof license === 'object' && typeof license.type === 'string') return license.type;
  return NO_LICENSE;
}

/** The lockfile's `packages` map as [key, entry] pairs, refusing formats it cannot check. */
function lockfileEntries(text) {
  const { lockfileVersion, packages } = JSON.parse(text);
  // A v1 lockfile has only a nested `dependencies` tree; reading it as an empty `packages`
  // map would report a pass over nothing. Anything newer than v3 is an unknown format.
  if (lockfileVersion !== 2 && lockfileVersion !== 3) {
    throw new Error(
      `unsupported lockfileVersion ${JSON.stringify(lockfileVersion)}; regenerate it with npm 7+ (lockfileVersion 2 or 3)`,
    );
  }
  if (!packages || typeof packages !== 'object' || Array.isArray(packages)) {
    throw new Error(`lockfileVersion ${lockfileVersion} but no \`packages\` map; the lockfile cannot be checked`);
  }
  return Object.entries(packages);
}

const isInstalled = (key) => key.includes('node_modules/');

/** Installed third-party packages. Symlinked workspaces (`link: true`) are first-party. */
export function lockfilePackages(text) {
  return lockfileEntries(text)
    .filter(([key, entry]) => isInstalled(key) && !entry.link)
    .map(([key, entry]) => ({
      name: key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length),
      version: entry.version ?? '(unknown)',
      license: licenseOf(entry),
      dev: entry.dev === true,
    }));
}

/** The root project and each workspace: every entry that is not under node_modules/. */
export function firstPartyPackages(text) {
  return lockfileEntries(text)
    .filter(([key]) => !isInstalled(key))
    .map(([key, entry]) => ({
      name: entry.name ?? (key || '(root)'),
      version: entry.version ?? '(unversioned)',
      license: licenseOf(entry),
      dev: false,
    }));
}

export function matchingException(pkg, lockfile, exceptions = EXCEPTIONS) {
  return (
    exceptions.find(
      (exception) =>
        exception.name.test(pkg.name) && exception.license === pkg.license && exception.lockfiles.includes(lockfile),
    ) ?? null
  );
}

/** An exception without a lockfile scope would apply everywhere, so refuse it outright. */
function assertScoped(exceptions) {
  for (const { name, license, lockfiles } of exceptions) {
    if (!Array.isArray(lockfiles) || lockfiles.length === 0) {
      throw new Error(`exception ${name} (${license}) must list the lockfiles it covers`);
    }
  }
}

function readLockfile({ label, text }) {
  try {
    return { firstParty: firstPartyPackages(text), thirdParty: lockfilePackages(text) };
  } catch (error) {
    throw new Error(`${label}: ${error.message}`);
  }
}

/**
 * Checks every lockfile. Returns the violations, and the exceptions nothing matched so a
 * removed dependency's exception can be deleted rather than lingering as a silent pass.
 */
export function checkLockfiles(
  lockfiles,
  { allowed = ALLOWED, firstPartyLicenses = FIRST_PARTY_LICENSES, exceptions = EXCEPTIONS } = {},
) {
  assertScoped(exceptions);
  const used = new Set();
  const violations = lockfiles.flatMap((lockfile) => {
    const { firstParty, thirdParty } = readLockfile(lockfile);
    const ownViolations = firstParty
      .filter((pkg) => !firstPartyLicenses.has(pkg.license))
      .map((pkg) => ({ lockfile: lockfile.label, ...pkg, firstParty: true }));
    const depViolations = thirdParty
      .filter((pkg) => !isAllowedExpression(pkg.license, allowed))
      .filter((pkg) => {
        const exception = matchingException(pkg, lockfile.label, exceptions);
        if (exception) used.add(exception);
        return exception === null;
      })
      .map((pkg) => ({ lockfile: lockfile.label, ...pkg, firstParty: false }));
    return [...ownViolations, ...depViolations];
  });
  return { violations, unusedExceptions: exceptions.filter((exception) => !used.has(exception)) };
}

/** Every tracked package-lock.json, from git so untracked copies under node_modules are ignored. */
export function trackedLockfiles(root) {
  const output = execFileSync('git', ['ls-files', '-z', '--', ':(glob)**/package-lock.json', 'package-lock.json'], {
    cwd: root,
    encoding: 'utf8',
  });
  return [...new Set(output.split('\0').filter(Boolean))]
    .sort()
    .map((label) => ({ label, text: readFileSync(path.join(root, label), 'utf8') }));
}

export function formatViolations(violations) {
  const lines = [`${violations.length} package(s) declare a license outside the allowlist:`];
  for (const v of violations) {
    const tags = [v.dev ? 'dev' : null, v.firstParty ? 'first-party' : null].filter(Boolean);
    lines.push(`  ${v.lockfile}: ${v.name}@${v.version} — ${v.license}${tags.length ? ` (${tags.join(', ')})` : ''}`);
  }
  lines.push(
    'Replace the dependency, or, after review, add an exception with its reason to EXCEPTIONS in scripts/check-licenses.mjs. First-party packages must declare AGPL-3.0-only.',
  );
  return lines.join('\n');
}

/**
 * Renders a check result. In --json mode stdout carries only the JSON document; notes about
 * stale exceptions go to stderr, never appended to stdout.
 */
export function report({ lockfiles, violations, unusedExceptions }, { json = false } = {}) {
  const stdout = [];
  const stderr = [];
  const notes = unusedExceptions.map(
    ({ name, license }) => `note: exception ${name} (${license}) matched nothing and can be removed.`,
  );
  if (json) {
    const stale = unusedExceptions.map(({ name, license }) => ({ name: String(name), license }));
    stdout.push(JSON.stringify({ violations, unusedExceptions: stale }, null, 2));
    stderr.push(...notes);
  } else {
    stdout.push(...notes);
  }
  if (violations.length > 0) {
    stderr.push(formatViolations(violations));
  } else if (!json) {
    stdout.push(`Licenses OK across ${lockfiles.length} lockfiles: ${lockfiles.map((l) => l.label).join(', ')}.`);
  }
  const join = (lines) => (lines.length > 0 ? `${lines.join('\n')}\n` : '');
  return { stdout: join(stdout), stderr: join(stderr), exitCode: violations.length > 0 ? 1 : 0 };
}

function main(argv) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const lockfiles = trackedLockfiles(root);
  if (lockfiles.length === 0) {
    process.stderr.write('No tracked package-lock.json found; refusing to report a pass over nothing.\n');
    process.exit(1);
  }
  let result;
  try {
    result = checkLockfiles(lockfiles);
  } catch (error) {
    process.stderr.write(`License check failed: ${error.message}\n`);
    process.exit(1);
  }
  const { stdout, stderr, exitCode } = report({ lockfiles, ...result }, { json: argv.includes('--json') });
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  // exitCode rather than exit(), so a piped --json document is flushed in full.
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
