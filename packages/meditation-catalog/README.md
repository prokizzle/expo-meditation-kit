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

## Covers

`coverForLesson(id, courses, sessionsByCourse, ownAsset)` picks the one cover a lesson or talk shows: the course session's cover first, then the lesson's own cover, then the course cover. It returns `{ asset?, n? }`, where `n` is the lesson's 1-based place in its course, for a numbered square when there is no cover at all.

`createFindCover(content)` wraps it as the `findCover` that `sessionArtworkUrl` in `@prokizzle/meditation-playback` takes:

```ts
import { createFindCover } from '@prokizzle/meditation-catalog';

const findCover = createFindCover(content);
const artwork = await sessionArtworkUrl({ lessonId, ownAsset: meditation.coverAsset, findCover, resolve });
```

## License

AGPL-3.0-only. Copyright Nick Prokesch.
