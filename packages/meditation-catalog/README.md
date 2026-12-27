# @prokizzle/meditation-catalog

Catalog types, a reader and row mappers for Expo meditation apps. It reads the catalog format (`schema` 1) that [Meditation Studio](https://github.com/prokizzle/meditation-studio) writes: a `catalog.json` next to an audio folder. Relative `audio/<sha256>.mp3` paths resolve against the catalog URL, whether it is `https:` or `file:`. Fetch and storage are injected.

## Install

```sh
npx expo install @prokizzle/meditation-catalog
```

No config plugin.

## Usage

```ts
import { STANDARD_FLOOR, createCatalogContent, createCatalogReader } from '@prokizzle/meditation-catalog';

const reader = createCatalogReader({
  url: 'https://example.com/catalog/catalog.json',
  catalog: 'example', // the name the document must carry; also keys the offline cache
  fetch: (url, init) => fetch(url, init),
  storage: {
    getItem: (key) => myStorage.getItem(key),
    setItem: (key, value) => myStorage.setItem(key, value),
  },
});

const content = createCatalogContent(() => reader.read(), STANDARD_FLOOR);
const meditations = await content.listMeditations();
const chunks = await content.getChunksForMeditation(meditations[0].id);
```

If the host is unreachable, `read()` falls back to the last good copy. Each catalog name has its own cache entry.

## License

AGPL-3.0-only. Copyright Nick Prokesch.
