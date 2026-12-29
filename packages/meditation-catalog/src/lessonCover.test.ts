import { type CatalogContent, type Course, type CourseSession, coverForLesson, createFindCover } from './index';

const course = (id: string, meditationIds: string[], coverAsset?: string): Course => ({
  id,
  title: id,
  meditationIds,
  ...(coverAsset ? { coverAsset } : {}),
});

const session = (n: number, coverAsset?: string, talkId?: string): CourseSession => ({
  id: `s${n}`,
  courseId: 'paired',
  order: n,
  title: `Part ${n}`,
  description: '',
  meditationId: `m${n}`,
  notice: '',
  ...(talkId ? { talk: { id: talkId, title: 'Talk', duration: 60, audioUrl: 'storage://b/t.mp3' } } : {}),
  ...(coverAsset ? { coverAsset } : {}),
});

const courses = [
  course('paired', ['m1', 'm2'], 'storage://c/course.png'),
  course('plain', ['p1', 'p2'], 'storage://c/plain.png'),
];
const sessions = new Map([['paired', [session(1, 'storage://c/s1.png', 't1'), session(2)]]]);

describe('coverForLesson', () => {
  it('gives a session meditation and its talk the session cover and place', () => {
    expect(coverForLesson('m1', courses, sessions, 'storage://c/own.png')).toEqual({ asset: 'storage://c/s1.png', n: 1 });
    expect(coverForLesson('t1', courses, sessions)).toEqual({ asset: 'storage://c/s1.png', n: 1 });
  });

  it('leaves a session without a cover to the numbered fallback', () => {
    expect(coverForLesson('m2', courses, sessions, 'storage://c/own.png')).toEqual({ n: 2 });
  });

  it("uses a plain course lesson's own cover, then its course cover", () => {
    expect(coverForLesson('p2', courses, sessions, 'storage://c/own.png')).toEqual({ asset: 'storage://c/own.png', n: 2 });
    expect(coverForLesson('p1', courses, sessions)).toEqual({ asset: 'storage://c/plain.png', n: 1 });
  });

  it("keeps a standalone meditation's own cover, or none", () => {
    expect(coverForLesson('solo', courses, sessions, 'storage://c/own.png')).toEqual({ asset: 'storage://c/own.png' });
    expect(coverForLesson('solo', courses, sessions)).toEqual({});
    expect(coverForLesson(undefined, courses, sessions)).toEqual({});
    expect(coverForLesson(undefined, courses, sessions, 'storage://c/own.png')).toEqual({ asset: 'storage://c/own.png' });
  });

  it('gives a course lesson with no cover anywhere just its place', () => {
    expect(coverForLesson('x2', [course('bare', ['x1', 'x2'])], new Map())).toEqual({ n: 2 });
  });
});

function content(overrides: Partial<CatalogContent> = {}): CatalogContent {
  return {
    listMeditations: async () => [],
    getMeditation: async () => null,
    getChunksForMeditation: async () => [],
    listCourses: async () => courses,
    getCourse: async () => null,
    listCourseSessions: async (courseId) => sessions.get(courseId) ?? [],
    getTalk: async () => null,
    ...overrides,
  };
}

describe('createFindCover', () => {
  it('resolves the cover asset from the catalog, for sessionArtworkUrl', async () => {
    const findCover = createFindCover(content());
    await expect(findCover('m1', 'storage://c/own.png')).resolves.toBe('storage://c/s1.png');
    await expect(findCover('p1', undefined)).resolves.toBe('storage://c/plain.png');
    await expect(findCover('m2', 'storage://c/own.png')).resolves.toBeUndefined();
    await expect(findCover('solo', 'storage://c/own.png')).resolves.toBe('storage://c/own.png');
  });

  it('reads each course once per lookup', async () => {
    const listCourseSessions = jest.fn(async (courseId: string) => sessions.get(courseId) ?? []);
    await createFindCover(content({ listCourseSessions }))('m1', undefined);
    expect(listCourseSessions.mock.calls.map(([id]) => id)).toEqual(['paired', 'plain']);
  });

  it('rejects when the catalog cannot be read, so the caller falls back to the own cover', async () => {
    const findCover = createFindCover(
      content({
        listCourses: async () => {
          throw new Error('offline');
        },
      }),
    );
    await expect(findCover('m1', 'storage://c/own.png')).rejects.toThrow('offline');
  });
});
