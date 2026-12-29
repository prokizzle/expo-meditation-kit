import type { CatalogContent } from './content';
import type { Course, CourseSession } from './types';

/**
 * The one image a lesson shows everywhere (lists, the lesson page, the player, the lock screen).
 * `n` is the lesson's 1-based place in its course, for a plain numbered square when there is no
 * cover at all.
 */
export interface LessonCover {
  asset?: string;
  n?: number;
}

const withAsset = (asset: string | undefined, n?: number): LessonCover => ({
  ...(asset ? { asset } : {}),
  ...(n === undefined ? {} : { n }),
});

/**
 * Resolves `id` (a meditation or a course session's talk) against the catalog. Order: the course
 * session's cover, used alone so one session is one image; else the lesson's own cover; else its
 * course's cover. A lesson in no course keeps its own cover, or none.
 */
export function coverForLesson(
  id: string | undefined,
  courses: readonly Course[],
  sessionsByCourse: ReadonlyMap<string, readonly CourseSession[]>,
  ownAsset?: string,
): LessonCover {
  if (!id) return withAsset(ownAsset);
  for (const course of courses) {
    const sessions = sessionsByCourse.get(course.id) ?? [];
    const at = sessions.findIndex((s) => s.meditationId === id || s.talk?.id === id);
    if (at >= 0) return withAsset(sessions[at].coverAsset, at + 1);
  }
  for (const course of courses) {
    const at = course.meditationIds.indexOf(id);
    if (at >= 0) return withAsset(ownAsset ?? course.coverAsset, at + 1);
  }
  return withAsset(ownAsset);
}

/** The cover lookup `sessionArtworkUrl` takes as `findCover`. */
export type FindCover = (lessonId: string, ownAsset: string | undefined) => Promise<string | undefined>;

/**
 * A `findCover` over catalog content: reads the courses and their sessions, then applies
 * coverForLesson. Rejects when the catalog cannot be read; sessionArtworkUrl then uses the
 * lesson's own cover.
 */
export function createFindCover(content: Pick<CatalogContent, 'listCourses' | 'listCourseSessions'>): FindCover {
  return async (lessonId, ownAsset) => {
    const courses = await content.listCourses();
    const sessions = await Promise.all(courses.map((c) => content.listCourseSessions(c.id)));
    const sessionsByCourse = new Map(courses.map((c, i) => [c.id, sessions[i]] as const));
    return coverForLesson(lessonId, courses, sessionsByCourse, ownAsset).asset;
  };
}
