import type { Chunk, Course, CourseSession, Meditation, Talk } from '../firebase/firestore';
import { flooredMeditation } from '../playback/chunkFloor';
import { assembleCourseSessions, rowToChunk, rowToCourse, rowToMeditation, rowToTalk } from '../supabase/mappers';
import type { StaticCatalog } from './staticCatalog';

/**
 * The content reads (the same seven supabase/content.ts offers) answered from the static catalog
 * (goodparts-dfkb). Everything in the document is published, so there is no status to check. Pure:
 * the catalog read and the floor are injected; catalog/content.ts wires the app's.
 */
export interface ChunkFloor {
  floorMs: number | null;
  minGapMs: number;
  bellReserveMs: number;
}

export interface CatalogContent {
  listMeditations(): Promise<Meditation[]>;
  getMeditation(id: string): Promise<Meditation | null>;
  getChunksForMeditation(meditationId: string): Promise<Chunk[]>;
  listCourses(): Promise<Course[]>;
  getCourse(id: string): Promise<Course | null>;
  listCourseSessions(courseId: string): Promise<CourseSession[]>;
  getTalk(id: string): Promise<Talk | null>;
}

const byOrder = <T extends { order_index: number }>(a: T, b: T) => a.order_index - b.order_index;

export function createStaticContent(read: () => Promise<StaticCatalog>, floor: ChunkFloor): CatalogContent {
  /** A row as the app shows and plays it: floored at 10:00 with its gaps and bell room (SAT-143, SAT-142). */
  const toMeditation = (catalog: StaticCatalog, row: StaticCatalog['meditations'][number]): Meditation => {
    const meditation = rowToMeditation(row);
    const durations = catalog.chunks.filter((c) => c.meditation_id === row.id).map((c) => Number(c.duration));
    return flooredMeditation(meditation, floor.floorMs, durations, floor.minGapMs, floor.bellReserveMs);
  };
  return {
    async listMeditations() {
      const catalog = await read();
      return catalog.meditations.map((row) => toMeditation(catalog, row));
    },
    async getMeditation(id) {
      const catalog = await read();
      const row = catalog.meditations.find((m) => m.id === id);
      return row ? toMeditation(catalog, row) : null;
    },
    async getChunksForMeditation(meditationId) {
      const catalog = await read();
      return catalog.chunks.filter((c) => c.meditation_id === meditationId).sort(byOrder).map(rowToChunk);
    },
    async listCourses() {
      return (await read()).courses.map(rowToCourse);
    },
    async getCourse(id) {
      const row = (await read()).courses.find((c) => c.id === id);
      return row ? rowToCourse(row) : null;
    },
    async listCourseSessions(courseId) {
      const catalog = await read();
      const sessions = catalog.courseSessions.filter((s) => s.course_id === courseId).sort(byOrder);
      const talkIds = new Set(sessions.map((s) => s.talk_id));
      return assembleCourseSessions(sessions, catalog.talks.filter((t) => talkIds.has(t.id)));
    },
    async getTalk(id) {
      const row = (await read()).talks.find((t) => t.id === id);
      return row ? rowToTalk(row) : null;
    },
  };
}
