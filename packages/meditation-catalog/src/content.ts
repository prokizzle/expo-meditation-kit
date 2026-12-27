import { type ChunkFloor, flooredMeditation } from './floor';
import { assembleCourseSessions, rowToChunk, rowToCourse, rowToMeditation, rowToTalk } from './mappers';
import type { Catalog } from './parse';
import type { Chunk, Course, CourseSession, Meditation, Talk } from './types';

/**
 * The seven content reads, answered from a parsed catalog. Everything in the document is
 * published, so there is no status to check. Pure: the catalog read and the floor are injected.
 */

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

export function createCatalogContent(read: () => Promise<Catalog>, floor: ChunkFloor): CatalogContent {
  /** A row as a player shows and plays it: floored by the given floor, with its gaps and bell room. */
  const toMeditation = (catalog: Catalog, row: Catalog['meditations'][number]): Meditation => {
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
