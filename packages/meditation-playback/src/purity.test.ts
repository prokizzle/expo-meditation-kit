// The library runs in any app: it imports no platform, error-reporting, storage, routing or
// backend SDK. Those come in through PlaybackManagerDeps.

// Node built-ins, typed here so the package needs no @types/node.
declare const require: (id: string) => unknown;
declare const __dirname: string;
const { readdirSync, readFileSync, statSync } = require('node:fs') as {
  readdirSync(dir: string): string[];
  readFileSync(file: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
};
const { join, relative } = require('node:path') as {
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
};

function sources(dir: string = __dirname): { file: string; text: string }[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) return [];
    return [{ file: relative(__dirname, path), text: readFileSync(path, 'utf8') }];
  });
}

test('reads the library sources', () => {
  expect(sources().map((s) => s.file)).toEqual(expect.arrayContaining(['index.ts', 'manager.ts', 'store.ts']));
});

test('imports nothing app-specific', () => {
  for (const src of sources()) {
    const appSpecific = /from ['"](react-native|@sentry\/|expo-crypto|@react-native-async-storage|expo-router|firebase|@supabase)/;
    expect({ file: src.file, appSpecific: appSpecific.test(src.text) }).toEqual({ file: src.file, appSpecific: false });
  }
});

test('imports no relative path outside the package', () => {
  for (const src of sources()) {
    // A top-level file may not go up at all; a file in a subfolder only up to src/.
    const upward = src.file.includes('/') ? /from ['"]\.\.\/\.\.\//m : /from ['"]\.\.\//m;
    expect({ file: src.file, escapes: upward.test(src.text) }).toEqual({ file: src.file, escapes: false });
  }
});

export {};
