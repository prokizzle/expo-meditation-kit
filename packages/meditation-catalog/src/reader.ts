import { type Catalog, parseCatalog } from './parse';

/**
 * Reads a catalog once per run, and keeps the last good document on the device so a library
 * still opens offline. Pure: fetch and storage are injected, so the library imports no storage
 * module.
 */
/** One cache entry per catalog name: two catalogs on a device never read each other's document. */
export const catalogCacheKey = (catalog: string): string => `meditation-catalog:v1:${catalog}`;
/** How long the host gets before the read falls back to the cache: a captive portal or a dead link must not stall the library. */
export const CATALOG_TIMEOUT_MS = 10_000;

export interface CatalogStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type CatalogFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface CatalogReader {
  /** The parsed catalog: fetched, or the cached one when the host is unreachable. Rejects with neither. */
  read(): Promise<Catalog>;
}

export function createCatalogReader(deps: {
  url: string;
  /** The catalog's name: what the document must say, and what its cache entry is keyed by. */
  catalog: string;
  fetch: CatalogFetch;
  storage: CatalogStorage;
  timeoutMs?: number;
}): CatalogReader {
  let inFlight: Promise<Catalog> | null = null;
  const timeoutMs = deps.timeoutMs ?? CATALOG_TIMEOUT_MS;
  const cacheKey = catalogCacheKey(deps.catalog);

  async function fetchJson(): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await deps.fetch(deps.url, { headers: { Accept: 'application/json' }, signal: controller.signal });
      if (!response.ok) throw new Error(`catalog: HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fromHost(): Promise<Catalog> {
    const json = await fetchJson();
    const catalog = parseCatalog(json, deps.url, { catalog: deps.catalog });
    try {
      await deps.storage.setItem(cacheKey, JSON.stringify(json));
    } catch {
      // The cache is a convenience: a phone that cannot keep it still plays online.
    }
    return catalog;
  }

  async function fromCache(): Promise<Catalog | null> {
    try {
      const raw = await deps.storage.getItem(cacheKey);
      return raw === null ? null : parseCatalog(JSON.parse(raw), deps.url, { catalog: deps.catalog });
    } catch {
      return null;
    }
  }

  async function readOnce(): Promise<Catalog> {
    try {
      return await fromHost();
    } catch (err) {
      // A document the host served but that does not parse is a publish error, not a bad connection:
      // the cache would be the previous catalog, so it is still the better thing to show.
      const cached = await fromCache();
      if (cached) return cached;
      throw err;
    }
  }

  return {
    read() {
      inFlight ??= readOnce().catch((err: unknown) => {
        inFlight = null;
        throw err;
      });
      return inFlight;
    },
  };
}
