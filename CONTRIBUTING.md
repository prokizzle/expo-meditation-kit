# Contributing

## Setup

Node 22 (see `mise.toml`).

```sh
npm ci --legacy-peer-deps
npm ci --legacy-peer-deps --prefix tools/biome   # the linter, pinned apart from the workspace lockfile
```

`legacy-peer-deps=true` is in `.npmrc` on purpose: the Expo 58 dependency tree needs it.

## Checks

CI runs three jobs. Run the matching commands before you open a pull request.

- `js`: `npm run typecheck`, `npm run lint`, `npm test -- --coverage`, `npm run test:scripts`, `npm run build`, `npm run check:brand`, `npm pack --dry-run --workspaces`.
- `ios`: the Swift tests of both native packages with Tuist, then `npm run ios:build`.
- `android`: `npm run android:unit` with Java 17.

## Rules

- Write the test first, watch it fail, then make it pass.
- Keep app services out of the libraries. Storage, error reporting, URL signing and app lifecycle are injected through small interfaces.
- Do not add Firebase, Supabase, Sentry, expo-router, theme or AsyncStorage imports to a package.
- `npm run check:brand` lists names that must not appear anywhere in the tree. Fix a hit; do not edit the word list to silence it.

## Releases

Describe a change with `npx changeset`. When changesets reach `main`, CI opens a version PR. CI never publishes and holds no npm token: publishing is done locally by the maintainer.

## License

By contributing you agree your work is licensed under AGPL-3.0-only.
