import type { ChunkRow, CourseRow, CourseSessionRow, MeditationRow, TalkRow } from '../supabase/mappers';

/**
 * The static Example catalog (goodparts-dfkb): one JSON document on Firebase Hosting, written by
 * tools/meditation-pipeline/static_catalog.py, holding every published row in the Supabase row
 * shape the mappers already read. Audio and covers sit beside it under content-hash paths, named
 * relative to the document (`audio/<sha256>.mp3`, `covers/<sha256>.png`); this resolves them to
 * absolute URLs the player and the image views load as they are. Pure: parsing only.
 */
export const STATIC_CATALOG_SCHEMA = 1;
/** The document's `catalog` field: the writer names the catalog, so a wrong hosting URL fails here, not at playback. */
export const STATIC_CATALOG_NAME = 'example';

export interface StaticCatalog {
  readonly generatedAt: string | null;
  readonly meditations: readonly MeditationRow[];
  readonly chunks: readonly ChunkRow[];
  readonly courses: readonly CourseRow[];
  readonly talks: readonly TalkRow[];
  readonly courseSessions: readonly CourseSessionRow[];
}

export class StaticCatalogError extends Error {
  constructor(message: string) {
    super(`static catalog: ${message}`);
    this.name = 'StaticCatalogError';
  }
}

type Row = Record<string, unknown>;

function rows(doc: Row, table: string): Row[] {
  const value = doc[table];
  if (!Array.isArray(value)) throw new StaticCatalogError(`${table} is not a list`);
  return value.map((row, index) => {
    if (typeof row !== 'object' || row === null || typeof (row as Row).id !== 'string') {
      throw new StaticCatalogError(`${table}[${index}] has no id`);
    }
    return row as Row;
  });
}

/** `audio/x.mp3` against the catalog URL; an absolute URL, or null, as it is. */
function resolved(value: unknown, catalogUrl: string): string | null {
  if (typeof value !== 'string' || value === '') return null;
  return new URL(value, catalogUrl).toString();
}

/** A chunk's or talk's audio, which the writer guarantees; its absence is a publish error, not something to play. */
function requiredAudio(row: Row, table: string, catalogUrl: string): string {
  const audio = resolved(row.audio_url, catalogUrl);
  if (audio === null) throw new StaticCatalogError(`${table} ${String(row.id)} has no audio_url`);
  return audio;
}

export function parseStaticCatalog(json: unknown, catalogUrl: string): StaticCatalog {
  if (typeof json !== 'object' || json === null) throw new StaticCatalogError('not an object');
  const doc = json as Row;
  if (doc.schema !== STATIC_CATALOG_SCHEMA) throw new StaticCatalogError(`schema must be ${STATIC_CATALOG_SCHEMA}`);
  if (doc.catalog !== STATIC_CATALOG_NAME) throw new StaticCatalogError(`catalog must be ${STATIC_CATALOG_NAME}`);
  const url = (value: unknown) => resolved(value, catalogUrl);
  const meditations = rows(doc, 'meditations').map((r) => ({
    ...(r as unknown as MeditationRow),
    audio_url: url(r.audio_url),
    cover_asset: url(r.cover_asset),
    ambient_url: url(r.ambient_url),
  }));
  // The transcript is never shown, so the catalog carries none.
  const chunks = rows(doc, 'chunks').map((r) => ({
    ...(r as unknown as ChunkRow),
    text: null,
    audio_url: requiredAudio(r, 'chunks', catalogUrl),
  }));
  const courses = rows(doc, 'courses').map((r) => ({ ...(r as unknown as CourseRow), cover_asset: url(r.cover_asset) }));
  const talks = rows(doc, 'talks').map((r) => ({
    ...(r as unknown as TalkRow),
    audio_url: requiredAudio(r, 'talks', catalogUrl),
    cover_asset: url(r.cover_asset),
  }));
  const courseSessions = rows(doc, 'course_sessions').map((r) => ({
    ...(r as unknown as CourseSessionRow),
    cover_asset: url(r.cover_asset),
  }));
  return {
    generatedAt: typeof doc.generated_at === 'string' ? doc.generated_at : null,
    meditations,
    chunks,
    courses,
    talks,
    courseSessions,
  };
}
