import type { TimestampLike } from './mappers';

export type ChunkFunction = 'intro' | 'body' | 'rescue' | 'closing';

export interface Meditation {
  id: string;
  title: string;
  theme: string;
  hasChunks: boolean;
  /** Seconds. For a chunk-built meditation, the listed session length (see floor.ts). */
  duration: number;
  audioUrl?: string;
  coverAsset?: string;
  /** A short line a player can show above the scrubber. */
  mantra?: string;
  /** The teacher's display name. */
  author?: string;
  /** An optional ambient soundscape for this meditation, and the label of its toggle. */
  ambientUrl?: string;
  ambientLabel?: string;
  /** Set on a draft row, for catalogs that carry a status. */
  isDraft?: boolean;
}

export interface Chunk {
  id: string;
  meditationId: string | null;
  order: number;
  function: ChunkFunction;
  text: string;
  audioUrl: string;
  /** Seconds of audio. */
  duration: number;
}

export interface Course {
  id: string;
  title: string;
  meditationIds: readonly string[];
  description?: string;
  coverAsset?: string;
  /** Sort key: lower comes first. Unset sorts to the end. */
  order?: number;
  /** When the course was first published. Optional: a row may carry none. */
  publishedAt?: TimestampLike;
  isDraft?: boolean;
}

/** One recording played whole before a session's meditation. */
export interface Talk {
  id: string;
  title: string;
  author?: string;
  /** Recording length in seconds; 0 when unknown. */
  duration: number;
  audioUrl: string;
  coverAsset?: string;
  isDraft?: boolean;
}

/** One session of a course: an optional talk, then a meditation, with a notice. */
export interface CourseSession {
  id: string;
  courseId: string;
  order: number;
  title: string;
  description: string;
  /** Absent when the session has none, or when its talk is not readable. */
  talk?: Talk;
  meditationId: string;
  notice: string;
  coverAsset?: string;
  isDraft?: boolean;
}
