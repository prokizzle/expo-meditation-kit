/**
 * Signed URLs for catalog audio and covers kept in a private storage bucket.
 *
 * A catalog names such a file as `storage://<bucket>/<object key>`. The app injects a `SignBatch`
 * that signs object keys with its storage host (an S3 presigner, Supabase Storage, and so on);
 * this module batches per bucket and caches the results.
 *
 * Both native players cache audio by the full URL, token included. A URL is therefore reused while
 * it has more than an hour left, so a session in that window hits the cache instead of downloading
 * the audio again. iOS fetches each chunk only when it is about to play; six hours covers any
 * session that is not paused for hours, and a load that fails is signed again once (see
 * canResignAudio and LoadSessionArgs.resign).
 */

export const CATALOG_AUDIO_SCHEME = 'storage://';
export const SIGNED_URL_TTL_SECONDS = 6 * 60 * 60;
/** A cached URL with less than this left is signed again. */
export const SIGNED_URL_MIN_REMAINING_MS = 60 * 60 * 1000;

export interface CatalogAudioRef {
  bucket: string;
  key: string;
}

/** The bucket and object key of a `storage://<bucket>/<key>` value, or null for anything else. */
export function parseCatalogAudioRef(value: string): CatalogAudioRef | null {
  if (!value.startsWith(CATALOG_AUDIO_SCHEME)) return null;
  const rest = value.slice(CATALOG_AUDIO_SCHEME.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) return null;
  return { bucket: rest.slice(0, slash), key: rest.slice(slash + 1) };
}

/** One signing result. `path` is the object key it is for; a failed key has `error` set. */
export interface SignedObject {
  path: string | null;
  signedUrl: string | null;
  error: string | null;
}

/** Signs `keys` in `bucket` for `ttlSeconds`, one result per key. Rejects if the call itself fails. */
export type SignBatch = (bucket: string, keys: readonly string[], ttlSeconds: number) => Promise<readonly SignedObject[]>;

export interface CatalogAudioSigner {
  /** The signed URL of every storage ref in `values` that could be signed. Other values are left out. */
  signAll(values: readonly string[]): Promise<Map<string, string>>;
  /** The signed URL of one storage ref. Rejects for any other value or a ref that could not be signed. */
  signOne(value: string): Promise<string>;
  /** Drops cached URLs, so the next request signs again. */
  forget(values: readonly string[]): void;
}

interface Entry {
  url: string;
  expiresAt: number;
}

export function createCatalogAudioSigner(sign: SignBatch, now: () => number = Date.now): CatalogAudioSigner {
  const cache = new Map<string, Entry>();

  const fresh = (value: string): string | undefined => {
    const entry = cache.get(value);
    return entry && entry.expiresAt - now() > SIGNED_URL_MIN_REMAINING_MS ? entry.url : undefined;
  };

  /** Storage refs without a fresh URL, grouped by bucket as object key to ref. */
  const stale = (values: readonly string[]): Map<string, Map<string, string>> => {
    const byBucket = new Map<string, Map<string, string>>();
    for (const value of new Set(values)) {
      const ref = parseCatalogAudioRef(value);
      if (!ref || fresh(value)) continue;
      const keys = byBucket.get(ref.bucket) ?? new Map<string, string>();
      keys.set(ref.key, value);
      byBucket.set(ref.bucket, keys);
    }
    return byBucket;
  };

  const signBucket = async (bucket: string, keys: Map<string, string>): Promise<void> => {
    const mintedAt = now();
    const results = await sign(bucket, [...keys.keys()], SIGNED_URL_TTL_SECONDS);
    for (const result of results) {
      const value = result.path === null ? undefined : keys.get(result.path);
      if (value && result.signedUrl && !result.error) {
        cache.set(value, { url: result.signedUrl, expiresAt: mintedAt + SIGNED_URL_TTL_SECONDS * 1000 });
      }
    }
  };

  const signAll = async (values: readonly string[]): Promise<Map<string, string>> => {
    for (const [bucket, keys] of stale(values)) await signBucket(bucket, keys);
    const urls = new Map<string, string>();
    for (const value of values) {
      const url = fresh(value);
      if (url) urls.set(value, url);
    }
    return urls;
  };

  const signOne = async (value: string): Promise<string> => {
    if (!parseCatalogAudioRef(value)) throw new Error('Not a catalog audio ref');
    const url = (await signAll([value])).get(value);
    if (!url) throw new Error('Could not sign catalog audio');
    return url;
  };

  const forget = (values: readonly string[]): void => {
    for (const value of values) cache.delete(value);
  };

  return { signAll, signOne, forget };
}

/**
 * Whether a session's audio can be signed again after a failure: only when some of it is a storage
 * ref, signed per session. A signed URL can expire mid-session or be refused; signing again mints
 * a new URL, which also misses any error body cached under the old one. Pass `resign` to
 * loadSession only when this is true; the manager uses it once per session, so a real outage
 * still shows the error.
 */
export function canResignAudio(audioValues: readonly string[]): boolean {
  return audioValues.some((value) => parseCatalogAudioRef(value) !== null);
}
