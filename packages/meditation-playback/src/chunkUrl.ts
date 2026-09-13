// Chunks may store:
//   (a) a signed Firebase Storage download URL  → firebasestorage.googleapis.com/...?token=...
//   (b) a raw GCS URL                           → storage.googleapis.com/<bucket>/<path>
//   (c) a bare storage path                     → meditations/chunks/...
// Raw GCS URLs return 403 — they must be routed through the Firebase SDK to get a signed URL.
export const GCS_BUCKET_PREFIX = 'https://storage.googleapis.com/goodparts-prod.firebasestorage.app/';

/**
 * Whether `audioUrl` can go to native playback as-is, with no signing step.
 *
 * In Supabase mode, content rows hold absolute, ready-to-play URLs, with one exception:
 * the seed copies Firestore `audioUrl` values unchanged, so a raw GCS URL can still appear.
 * That would 403 in the player, so it is never treated as playable and must be signed.
 */
export function isPlayableWithoutSigning(audioUrl: string, useSupabase: boolean): boolean {
  return useSupabase && /^https?:\/\//i.test(audioUrl) && !audioUrl.startsWith(GCS_BUCKET_PREFIX);
}
