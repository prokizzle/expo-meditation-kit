// Typed Firestore collection refs for the BO content model.
//
// Mirrors the schema in the iOS/Android apps:
//   meditations  - top-level catalog entries
//   chunks       - per-meditation audio segments (or standalone rescues)
//   courses      - ordered groupings of meditations

import { collection, getFirestore, doc, getDoc, getDocs, query, where, orderBy,
  type CollectionReference, type Timestamp } from '@react-native-firebase/firestore';
import { documentExists } from './documentExists';

export type ChunkFunction = 'intro' | 'body' | 'rescue' | 'closing';

export interface Meditation {
  id: string;
  title: string;
  theme: string;
  hasChunks: boolean;
  // Raw audio seconds — sum of all chunk audio. Not displayed to users;
  // the actual session length depends on the user's preferred duration.
  // Firestore field is `duration`; the native iOS Codable maps it to
  // `rawAudioDuration` via CodingKeys, but RN Firebase reads raw fields
  // without that transform — so we mirror the Firestore wire name.
  duration: number;
  audioUrl?: string;
  coverAsset?: string;
  // Short serif-italic line surfaced on the Player above the scrubber.
  mantra?: string;
  // Optional author / teacher display name. Defaults to the BO brand.
  author?: string;
  // Optional per-meditation ambient soundscape. `ambientUrl` is a Storage
  // path or signed/raw URL (resolved the same way as chunk audio);
  // `ambientLabel` is the user-facing toggle name (e.g. "Rain", "River").
  // Both fall back to the app default when absent.
  ambientUrl?: string;
  ambientLabel?: string;
  // Example only (SAT-126): set on a draft, which only a content reviewer can read.
  isDraft?: boolean;
}

export interface Chunk {
  id: string;
  meditationId: string | null;
  order: number;
  function: ChunkFunction;
  text: string;
  audioUrl: string;
  // Duration of the audio in seconds. Field name matches the native
  // iOS / Android Chunk entity (`duration`).
  duration: number;
}

export interface Course {
  id: string;
  title: string;
  meditationIds: readonly string[];
  description?: string;
  coverAsset?: string;
  // Sort key — lower comes first when ordering the course list. Optional
  // because legacy docs may not have it; unset values sort to the end.
  order?: number;
  // Server-set publish time. Library sorts oldest-first so users see
  // foundational content before later releases. Optional because the
  // type is a Firestore Timestamp and legacy docs may lack the field.
  publishedAt?: Timestamp;
  // Example only (SAT-126): set on a draft, which only a content reviewer can read.
  isDraft?: boolean;
}

/** A talk (SAT-130, Example only): one recording played whole before a session's meditation. */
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

/** One session of a course (SAT-130, Example only): an optional talk, then a meditation, with a notice. */
export interface CourseSession {
  id: string;
  courseId: string;
  order: number;
  title: string;
  description: string;
  /** Absent when the session has none, or when its talk is not readable (a draft). */
  talk?: Talk;
  meditationId: string;
  notice: string;
  coverAsset?: string;
  isDraft?: boolean;
}

// ── collection refs ────────────────────────────────────────────────────

export function meditationsCollection(): CollectionReference<Meditation> {
  return collection(getFirestore(), 'meditations') as CollectionReference<Meditation>;
}

export function chunksCollection(): CollectionReference<Chunk> {
  return collection(getFirestore(), 'chunks') as CollectionReference<Chunk>;
}

export function coursesCollection(): CollectionReference<Course> {
  return collection(getFirestore(), 'courses') as CollectionReference<Course>;
}

// ── one-shot reads ─────────────────────────────────────────────────────

export async function getCourse(courseId: string): Promise<Course | null> {
  const snap = await getDoc(doc(coursesCollection(), courseId));
  return documentExists(snap) ? ({ ...(snap.data() as Course), id: snap.id }) : null;
}

export async function getMeditation(meditationId: string): Promise<Meditation | null> {
  const snap = await getDoc(doc(meditationsCollection(), meditationId));
  return documentExists(snap) ? ({ ...(snap.data() as Meditation), id: snap.id }) : null;
}

export async function getChunksForMeditation(meditationId: string): Promise<readonly Chunk[]> {
  const snap = await getDocs(query(chunksCollection(),
    where('meditationId', '==', meditationId), orderBy('order', 'asc')));
  return snap.docs.map((doc) => ({ ...(doc.data() as Chunk), id: doc.id }));
}
