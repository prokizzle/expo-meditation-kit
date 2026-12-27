import type { ChunkRow, CourseRow, CourseSessionRow, MeditationRow, TalkRow } from './mappers';

/**
 * A catalog document in the Meditation Studio format (schema 1): one JSON file holding every
 * published row in the shape the mappers read. Audio and covers sit beside it under
 * content-hash paths, named relative to the document (`audio/<sha256>.mp3`,
 * `covers/<sha256>.png`); this resolves them to absolute URLs against the document's own URL, so
 * an `https://` host and a `file://` folder behave the same. Pure: parsing only.
 */
export const CATALOG_SCHEMA = 1;

export interface Catalog {
  readonly generatedAt: string | null;
  readonly meditations: readonly MeditationRow[];
  readonly chunks: readonly ChunkRow[];
  readonly courses: readonly CourseRow[];
  readonly talks: readonly TalkRow[];
  readonly courseSessions: readonly CourseSessionRow[];
}

export class CatalogError extends Error {
  constructor(message: string) {
    super(`catalog: ${message}`);
    this.name = 'CatalogError';
  }
}

type Row = Record<string, unknown>;

function rows(doc: Row, table: string): Row[] {
  const value = doc[table];
  if (!Array.isArray(value)) throw new CatalogError(`${table} is not a list`);
  return value.map((row, index) => {
    if (typeof row !== 'object' || row === null || typeof (row as Row).id !== 'string') {
      throw new CatalogError(`${table}[${index}] has no id`);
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
  if (audio === null) throw new CatalogError(`${table} ${String(row.id)} has no audio_url`);
  return audio;
}

export interface ParseOptions {
  /** The document's `catalog` field: the writer names the catalog, so a wrong URL fails here, not at playback. */
  catalog: string;
}

export function parseCatalog(json: unknown, catalogUrl: string, options: ParseOptions): Catalog {
  if (typeof json !== 'object' || json === null) throw new CatalogError('not an object');
  const doc = json as Row;
  if (doc.schema !== CATALOG_SCHEMA) throw new CatalogError(`schema must be ${CATALOG_SCHEMA}`);
  if (doc.catalog !== options.catalog) throw new CatalogError(`catalog must be ${options.catalog}`);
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
