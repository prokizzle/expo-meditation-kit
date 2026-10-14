import { parseCatalogAudioRef } from '../supabase/catalogAudio';

/** The two URL kinds both native engines download for lock-screen artwork. */
export function isArtworkUrl(value: string | undefined): value is string {
  return !!value && (value.startsWith('https://') || value.startsWith('file://'));
}

/**
 * The session cover as a URL the native engine can load: a catalog cover
 * (`storage://bucket/key`) is signed like catalog audio, an https or file URL passes through.
 * Anything else, or a failed signing, gives no artwork, and the engine shows the app icon:
 * a missing cover never blocks playback.
 */
export async function resolveArtworkUrl(
  asset: string | undefined,
  signOne: (ref: string) => Promise<string>,
): Promise<string | undefined> {
  if (!asset) return undefined;
  if (isArtworkUrl(asset)) return asset;
  if (!parseCatalogAudioRef(asset)) return undefined;
  try {
    const signed = await signOne(asset);
    return isArtworkUrl(signed) ? signed : undefined;
  } catch {
    return undefined;
  }
}

/** How long a session waits for its cover before it plays with the app icon instead. */
export const ARTWORK_TIMEOUT_MS = 3000;

/**
 * The lock-screen artwork for a session. `findCover` is the app's cover lookup (Example: the
 * session's cover wins over the lesson's own); without one, or when it fails, the lesson's own
 * cover is used. Settles within `timeoutMs` with no artwork rather than delaying playback.
 */
export function sessionArtworkUrl(args: {
  lessonId: string;
  ownAsset?: string;
  findCover?: (lessonId: string, ownAsset: string | undefined) => Promise<string | undefined>;
  signOne: (ref: string) => Promise<string>;
  timeoutMs?: number;
}): Promise<string | undefined> {
  const { lessonId, ownAsset, findCover, signOne, timeoutMs = ARTWORK_TIMEOUT_MS } = args;
  const resolve = async (): Promise<string | undefined> => {
    const asset = findCover ? await findCover(lessonId, ownAsset).catch(() => ownAsset) : ownAsset;
    return resolveArtworkUrl(asset, signOne);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), timeoutMs);
  });
  return Promise.race([resolve(), timeout]).finally(() => clearTimeout(timer));
}
