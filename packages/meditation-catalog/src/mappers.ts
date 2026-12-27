// Pure mappers: catalog rows (snake_case, as catalog.json holds them) to the domain models in types.ts.
import type { Chunk, ChunkFunction, Course, CourseSession, Meditation, Talk } from './types';

export interface MeditationRow {
  id: string;
  title: string;
  theme: string | null;
  has_chunks: boolean;
  duration: number | null;
  audio_url: string | null;
  cover_asset: string | null;
  mantra: string | null;
  author: string | null;
  ambient_url: string | null;
  ambient_label: string | null;
  /** A catalog that carries a status marks its unpublished rows 'draft'. */
  status?: string | null;
}

export interface ChunkRow {
  id: string;
  meditation_id: string | null;
  order_index: number;
  function: string;
  text: string | null;
  audio_url: string;
  duration: number;
}

export interface CourseRow {
  id: string;
  title: string;
  meditation_ids: string[];
  description: string | null;
  cover_asset: string | null;
  sort_order: number | null;
  published_at: string | null;
  status?: string | null;
}

export interface TalkRow {
  id: string;
  title: string;
  author: string | null;
  duration: number | null;
  audio_url: string;
  cover_asset: string | null;
  status?: string | null;
}

export interface CourseSessionRow {
  id: string;
  course_id: string;
  order_index: number;
  title: string;
  description: string | null;
  talk_id: string | null;
  meditation_id: string;
  notice: string;
  cover_asset: string | null;
  status?: string | null;
}

/** A timestamp readable three ways: `.toMillis()`, `.seconds` and `.toDate()`, so a consumer
 *  that sorts by either, or shows a date, works with it as it is. */
export interface TimestampLike {
  toMillis(): number;
  seconds: number;
  toDate(): Date;
}
export function timestampLike(iso: string | null): TimestampLike | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  // An unparseable timestamp would put a NaN into every sort: treat it as "no timestamp".
  if (Number.isNaN(ms)) return undefined;
  const date = new Date(ms);
  return { toMillis: () => ms, seconds: Math.floor(ms / 1000), toDate: () => new Date(date) };
}

/** Only a draft is marked, so published rows keep the shape every other catalog maps to. */
function draftMark(status: string | null | undefined): { isDraft?: true } {
  return status === 'draft' ? { isDraft: true } : {};
}

export function rowToMeditation(r: MeditationRow): Meditation {
  return {
    id: r.id,
    title: r.title,
    theme: r.theme ?? '',
    hasChunks: r.has_chunks,
    duration: r.duration ?? 0,
    audioUrl: r.audio_url ?? undefined,
    coverAsset: r.cover_asset ?? undefined,
    mantra: r.mantra ?? undefined,
    author: r.author ?? undefined,
    ambientUrl: r.ambient_url ?? undefined,
    ambientLabel: r.ambient_label ?? undefined,
    ...draftMark(r.status),
  };
}

export function rowToChunk(r: ChunkRow): Chunk {
  return {
    id: r.id,
    meditationId: r.meditation_id,
    order: r.order_index,
    // The catalog writer constrains this to the four ChunkFunction values.
    function: r.function as ChunkFunction,
    text: r.text ?? '',
    audioUrl: r.audio_url,
    duration: r.duration,
  };
}

export function rowToCourse(r: CourseRow): Course {
  return {
    id: r.id,
    title: r.title,
    meditationIds: r.meditation_ids,
    description: r.description ?? undefined,
    coverAsset: r.cover_asset ?? undefined,
    order: r.sort_order ?? undefined,
    publishedAt: timestampLike(r.published_at),
    ...draftMark(r.status),
  };
}

export function rowToTalk(r: TalkRow): Talk {
  return {
    id: r.id,
    title: r.title,
    ...(r.author ? { author: r.author } : {}),
    duration: r.duration ?? 0,
    audioUrl: r.audio_url,
    ...(r.cover_asset ? { coverAsset: r.cover_asset } : {}),
    ...draftMark(r.status),
  };
}

/** `talk` is the session's talk when the reader can read it; a session without one plays its meditation alone. */
export function rowToCourseSession(r: CourseSessionRow, talk: Talk | undefined): CourseSession {
  return {
    id: r.id,
    courseId: r.course_id,
    order: r.order_index,
    title: r.title,
    description: r.description ?? '',
    ...(talk ? { talk } : {}),
    meditationId: r.meditation_id,
    notice: r.notice,
    ...(r.cover_asset ? { coverAsset: r.cover_asset } : {}),
    ...draftMark(r.status),
  };
}

/**
 * A course's sessions in order, each with its talk when that talk is among the readable `talks` and
 * has a known length. sessionChunks plays whole audio only with a positive duration, so a talk
 * without one would open an empty player; its session plays the meditation alone instead.
 * The catalog writer always writes a positive duration.
 */
export function assembleCourseSessions(
  sessions: readonly CourseSessionRow[],
  talks: readonly TalkRow[],
): CourseSession[] {
  const playable = talks.filter((t) => typeof t.duration === 'number' && t.duration > 0);
  const talkById = new Map(playable.map((t) => [t.id, rowToTalk(t)]));
  return [...sessions]
    .sort((a, b) => a.order_index - b.order_index)
    .map((r) => rowToCourseSession(r, r.talk_id ? talkById.get(r.talk_id) : undefined));
}
