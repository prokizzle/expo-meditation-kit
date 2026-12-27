/** The two URL kinds both native engines download for lock-screen artwork. */
export function isArtworkUrl(value: string | undefined): value is string {
  return !!value && (value.startsWith('https://') || value.startsWith('file://'));
}

/**
 * The session cover as a URL the native engine can load: an https or file URL passes through,
 * anything else (a catalog ref, a relative path) goes to the app's `resolve`. A resolved value
 * the engines cannot load, or a failed resolve, gives no artwork, and the engine shows the app
 * icon: a missing cover never blocks playback.
 */
export async function resolveArtworkUrl(
  asset: string | undefined,
  resolve: (url: string) => Promise<string>,
): Promise<string | undefined> {
  if (!asset) return undefined;
  if (isArtworkUrl(asset)) return asset;
  try {
    const resolved = await resolve(asset);
    return isArtworkUrl(resolved) ? resolved : undefined;
  } catch {
    return undefined;
  }
}

/** How long a session waits for its cover before it plays with the app icon instead. */
export const ARTWORK_TIMEOUT_MS = 3000;

/**
 * The lock-screen artwork for a session. `findCover` is the app's cover lookup (for example a
 * course session's cover winning over the lesson's own); without one, or when it fails, the lesson's own
 * cover is used. Settles within `timeoutMs` with no artwork rather than delaying playback.
 */
export function sessionArtworkUrl(args: {
  lessonId: string;
  ownAsset?: string;
  findCover?: (lessonId: string, ownAsset: string | undefined) => Promise<string | undefined>;
  resolve: (url: string) => Promise<string>;
  timeoutMs?: number;
}): Promise<string | undefined> {
  const { lessonId, ownAsset, findCover, resolve, timeoutMs = ARTWORK_TIMEOUT_MS } = args;
  const lookup = async (): Promise<string | undefined> => {
    const asset = findCover ? await findCover(lessonId, ownAsset).catch(() => ownAsset) : ownAsset;
    return resolveArtworkUrl(asset, resolve);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), timeoutMs);
  });
  return Promise.race([lookup(), timeout]).finally(() => clearTimeout(timer));
}
