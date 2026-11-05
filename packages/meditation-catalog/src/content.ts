import { catalogAudio } from '../supabase/catalogAudioClient';
import { CATALOG_SOURCE, CHUNK_BELL_RESERVE_MS, CHUNK_MIN_GAP_MS, CHUNK_SESSION_FLOOR_MS } from '../supabase/config';
import * as supabaseContent from '../supabase/content';
import { createStaticContent, type CatalogContent } from './staticContent';
import { staticCatalogReader } from './staticCatalogInstance';

/**
 * The content reads every hook uses when the catalog is not on Firebase (goodparts-dfkb): from the
 * static catalog for Example, from Supabase for BecomingOne behind its flag. Same seven functions
 * either way, so the hooks branch once, on USE_FIREBASE_CATALOG.
 */
function staticContent(): CatalogContent {
  const reader = staticCatalogReader;
  if (!reader) throw new Error('catalog/content: no static catalog URL for this build');
  return createStaticContent(() => reader.read(), {
    floorMs: CHUNK_SESSION_FLOOR_MS,
    minGapMs: CHUNK_MIN_GAP_MS,
    bellReserveMs: CHUNK_BELL_RESERVE_MS,
  });
}

const content: CatalogContent = CATALOG_SOURCE === 'static' ? staticContent() : supabaseContent;

export const { listMeditations, getMeditation, getChunksForMeditation, listCourses, getCourse, listCourseSessions, getTalk } = content;

/**
 * A catalog asset as a URL the phone can load: a static catalog names absolute https URLs, which
 * pass through; a Supabase catalog names `storage://` objects, signed as the reader (SAT-126).
 */
export function signCatalogAsset(ref: string): Promise<string> {
  if (CATALOG_SOURCE === 'static') return Promise.resolve(ref);
  return catalogAudio.signOne(ref);
}
