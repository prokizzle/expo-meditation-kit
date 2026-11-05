import { parseStaticCatalog, type StaticCatalog } from './staticCatalog';

/**
 * Reads the static catalog once per run (goodparts-dfkb), and keeps the last good document on the
 * phone so the library and the player still open offline. Pure: fetch and storage are injected;
 * staticCatalogInstance.ts wires the app's.
 */
export const STATIC_CATALOG_CACHE_KEY = 'static-catalog:v1';
/** How long the host gets before the read falls back to the cache: a captive portal or a dead link must not stall the library. */
export const STATIC_CATALOG_TIMEOUT_MS = 10_000;

export interface CatalogStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface CatalogFetch {
  (url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
}

export interface StaticCatalogReader {
  /** The parsed catalog: fetched, or the cached one when the host is unreachable. Rejects with neither. */
  read(): Promise<StaticCatalog>;
}

export function createStaticCatalogReader(deps: {
  url: string;
  fetch: CatalogFetch;
  storage: CatalogStorage;
  timeoutMs?: number;
}): StaticCatalogReader {
  let inFlight: Promise<StaticCatalog> | null = null;
  const timeoutMs = deps.timeoutMs ?? STATIC_CATALOG_TIMEOUT_MS;

  async function fetchJson(): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await deps.fetch(deps.url, { headers: { Accept: 'application/json' }, signal: controller.signal });
      if (!response.ok) throw new Error(`static catalog: HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fromHost(): Promise<StaticCatalog> {
    const json = await fetchJson();
    const catalog = parseStaticCatalog(json, deps.url);
    try {
      await deps.storage.setItem(STATIC_CATALOG_CACHE_KEY, JSON.stringify(json));
    } catch {
      // The cache is a convenience: a phone that cannot keep it still plays online.
    }
    return catalog;
  }

  async function fromCache(): Promise<StaticCatalog | null> {
    try {
      const raw = await deps.storage.getItem(STATIC_CATALOG_CACHE_KEY);
      return raw === null ? null : parseStaticCatalog(JSON.parse(raw), deps.url);
    } catch {
      return null;
    }
  }

  async function readOnce(): Promise<StaticCatalog> {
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
