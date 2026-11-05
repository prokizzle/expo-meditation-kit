import { createStaticCatalogReader, STATIC_CATALOG_CACHE_KEY } from './staticCatalogClient';

const URL = 'https://example-content.web.app/catalog.json';
const good = {
  schema: 1, catalog: 'example', generated_at: 'now',
  meditations: [], chunks: [], courses: [], talks: [{ id: 't1', title: 'Why', author: null, duration: 1, audio_url: 'audio/a.mp3', cover_asset: null }],
  course_sessions: [],
};

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: jest.fn(async (key: string) => map.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      map.set(key, value);
    }),
  };
}

const okFetch = (body: unknown) => jest.fn(async () => ({ ok: true, status: 200, json: async () => body }));

describe('reading the static catalog (goodparts-dfkb)', () => {
  it('fetches once per run, caches the document, and hands every caller the same read', async () => {
    const fetchJson = okFetch(good);
    const storage = memoryStorage();
    const reader = createStaticCatalogReader({ url: URL, fetch: fetchJson, storage });
    const [a, b] = await Promise.all([reader.read(), reader.read()]);
    expect(a).toBe(b);
    expect(a.talks[0].audio_url).toBe('https://example-content.web.app/audio/a.mp3');
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(fetchJson).toHaveBeenCalledWith(URL, expect.objectContaining({ headers: expect.objectContaining({ Accept: 'application/json' }) }));
    expect(JSON.parse(storage.map.get(STATIC_CATALOG_CACHE_KEY) ?? '')).toEqual(good);
  });

  it('gives up on a host that does not answer in time and plays from the cache', async () => {
    const storage = memoryStorage({ [STATIC_CATALOG_CACHE_KEY]: JSON.stringify(good) });
    // A fetch that never settles on its own: only the abort signal ends it.
    const hanging = jest.fn((_url: string, init: { signal: AbortSignal }) => new Promise<never>((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('Aborted')));
    }));
    const reader = createStaticCatalogReader({ url: URL, fetch: hanging, storage, timeoutMs: 20 });
    await expect(reader.read()).resolves.toMatchObject({ talks: [{ id: 't1' }] });
    expect(hanging).toHaveBeenCalledTimes(1);
  });

  it('plays from the cached document when the host cannot be reached', async () => {
    const storage = memoryStorage({ [STATIC_CATALOG_CACHE_KEY]: JSON.stringify(good) });
    const reader = createStaticCatalogReader({ url: URL, fetch: jest.fn(async () => { throw new TypeError('Network request failed'); }), storage });
    await expect(reader.read()).resolves.toMatchObject({ talks: [{ id: 't1' }] });
  });

  it('rejects, and forgets the failed read, when there is no cache either; the next read tries again', async () => {
    const fetchJson = jest.fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => good });
    const reader = createStaticCatalogReader({ url: URL, fetch: fetchJson, storage: memoryStorage() });
    await expect(reader.read()).rejects.toThrow('Network request failed');
    await expect(reader.read()).resolves.toMatchObject({ talks: [{ id: 't1' }] });
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('treats a non-200 answer as unreachable, and never caches it', async () => {
    const storage = memoryStorage();
    const reader = createStaticCatalogReader({ url: URL, fetch: jest.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })), storage });
    await expect(reader.read()).rejects.toThrow('404');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('does not use a cached document that no longer parses, and does not fail on a broken cache store', async () => {
    const storage = memoryStorage({ [STATIC_CATALOG_CACHE_KEY]: '{"schema":2}' });
    const reader = createStaticCatalogReader({ url: URL, fetch: jest.fn(async () => { throw new Error('offline'); }), storage });
    await expect(reader.read()).rejects.toThrow('offline');
    const broken = { getItem: jest.fn(async () => { throw new Error('disk'); }), setItem: jest.fn(async () => { throw new Error('disk'); }) };
    const reader2 = createStaticCatalogReader({ url: URL, fetch: okFetch(good), storage: broken });
    await expect(reader2.read()).resolves.toMatchObject({ talks: [{ id: 't1' }] });
  });

  it('refuses a document that is not a catalog, without caching it', async () => {
    const storage = memoryStorage();
    const reader = createStaticCatalogReader({ url: URL, fetch: okFetch({ schema: 2 }), storage });
    await expect(reader.read()).rejects.toThrow(/schema/);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});
