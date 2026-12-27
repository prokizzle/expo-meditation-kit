import {
  rowToTalk, rowToCourseSession, assembleCourseSessions,
  rowToMeditation, rowToChunk, rowToCourse,
  type MeditationRow, type ChunkRow, type CourseRow, type TimestampLike,
} from './mappers';

/** The way a consumer sorts courses oldest-first: absent sorts to the end. */
function publishedMillis(course: { publishedAt?: TimestampLike }): number {
  const p = course.publishedAt;
  if (!p) return Number.MAX_SAFE_INTEGER;
  if (typeof p.toMillis === 'function') return p.toMillis();
  if (typeof p.seconds === 'number') return p.seconds * 1000;
  return Number.MAX_SAFE_INTEGER;
}

describe('rowToMeditation', () => {
  const base: MeditationRow = {
    id: 'm1', title: 'Calm', theme: 'rest', has_chunks: true, duration: 600,
    audio_url: 'a.mp3', cover_asset: 'c.png', mantra: 'be', author: 'Test Teacher',
    ambient_url: 'r.mp3', ambient_label: 'Rain',
  };
  it('maps snake_case to the Meditation model', () => {
    expect(rowToMeditation(base)).toEqual({
      id: 'm1', title: 'Calm', theme: 'rest', hasChunks: true, duration: 600,
      audioUrl: 'a.mp3', coverAsset: 'c.png', mantra: 'be', author: 'Test Teacher',
      ambientUrl: 'r.mp3', ambientLabel: 'Rain',
    });
  });
  it('defaults nullable content fields and theme/duration', () => {
    const m = rowToMeditation({
      ...base, theme: null, duration: null, audio_url: null, cover_asset: null,
      mantra: null, author: null, ambient_url: null, ambient_label: null, has_chunks: false,
    });
    expect(m.theme).toBe('');
    expect(m.duration).toBe(0);
    expect(m.hasChunks).toBe(false);
    expect(m.audioUrl).toBeUndefined();
    expect(m.ambientLabel).toBeUndefined();
  });
});

describe('rowToChunk', () => {
  it('maps order_index -> order and keeps function/duration', () => {
    const r: ChunkRow = { id: 'c1', meditation_id: 'm1', order_index: 2, function: 'body', text: 't', audio_url: 'a.mp3', duration: 30 };
    expect(rowToChunk(r)).toEqual({ id: 'c1', meditationId: 'm1', order: 2, function: 'body', text: 't', audioUrl: 'a.mp3', duration: 30 });
  });
  it('keeps a null meditation_id (standalone rescue) and defaults text', () => {
    const r: ChunkRow = { id: 'c2', meditation_id: null, order_index: 0, function: 'rescue', text: null, audio_url: 'a.mp3', duration: 30 };
    const c = rowToChunk(r);
    expect(c.meditationId).toBeNull();
    expect(c.text).toBe('');
  });
});

describe('rowToCourse', () => {
  const base: CourseRow = {
    id: 'co1', title: 'Course', meditation_ids: ['m1', 'm2'], description: 'd',
    cover_asset: 'c.png', sort_order: 1, published_at: '2026-01-01T00:00:00.000Z',
  };
  it('maps sort_order -> order and published_at -> a .toDate()-capable value', () => {
    const c = rowToCourse(base);
    expect(c.meditationIds).toEqual(['m1', 'm2']);
    expect(c.order).toBe(1);
    expect(c.publishedAt?.toDate()).toEqual(new Date('2026-01-01T00:00:00.000Z'));
  });
  it('publishedAt flows through publishedMillis (the real consumer)', () => {
    expect(publishedMillis(rowToCourse(base))).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
  });
  it('a null published_at sorts to the end via publishedMillis', () => {
    expect(publishedMillis(rowToCourse({ ...base, published_at: null }))).toBe(Number.MAX_SAFE_INTEGER);
  });
  it('an unparseable published_at is dropped (no NaN) and sorts to the end', () => {
    const c = rowToCourse({ ...base, published_at: 'not-a-real-date' });
    expect(c.publishedAt).toBeUndefined();
    expect(publishedMillis(c)).toBe(Number.MAX_SAFE_INTEGER);
  });
  it('defaults nullable fields and omits publishedAt when null', () => {
    const c = rowToCourse({ ...base, description: null, cover_asset: null, sort_order: null, published_at: null });
    expect(c.description).toBeUndefined();
    expect(c.order).toBeUndefined();
    expect(c.publishedAt).toBeUndefined();
  });
});

describe('draft status', () => {
  const med: MeditationRow = {
    id: 'm1', title: 'Calm', theme: null, has_chunks: true, duration: 60, audio_url: null,
    cover_asset: null, mantra: null, author: null, ambient_url: null, ambient_label: null,
  };
  const course: CourseRow = {
    id: 'c1', title: 'Start', meditation_ids: ['m1'], description: null, cover_asset: null,
    sort_order: null, published_at: null,
  };
  it('marks a draft row, which only a content reviewer can read', () => {
    expect(rowToMeditation({ ...med, status: 'draft' }).isDraft).toBe(true);
    expect(rowToCourse({ ...course, status: 'draft' }).isDraft).toBe(true);
  });
  it('leaves published rows, and catalogs without a status, unmarked', () => {
    expect(rowToMeditation({ ...med, status: 'published' })).not.toHaveProperty('isDraft');
    expect(rowToMeditation(med)).not.toHaveProperty('isDraft');
    expect(rowToCourse({ ...course, status: 'published' })).not.toHaveProperty('isDraft');
    expect(rowToCourse(course)).not.toHaveProperty('isDraft');
  });
});

describe('course sessions and talks', () => {
  it('maps a talk row to a Talk, marking a draft', () => {
    expect(rowToTalk({
      id: 'demo-talk-1', title: 'Why awareness', author: null, duration: 612,
      audio_url: 'https://example.com/audio/abc.mp3', cover_asset: null, status: 'draft',
    })).toEqual({
      id: 'demo-talk-1', title: 'Why awareness', duration: 612,
      audioUrl: 'https://example.com/audio/abc.mp3', isDraft: true,
    });
    expect(rowToTalk({
      id: 't', title: 'T', author: 'A', duration: null, audio_url: 'https://example.com/audio/k.mp3', cover_asset: 'https://example.com/covers/c.png',
    })).toEqual({ id: 't', title: 'T', author: 'A', duration: 0, audioUrl: 'https://example.com/audio/k.mp3', coverAsset: 'https://example.com/covers/c.png' });
  });

  it('maps a session row, attaching its talk when it has one', () => {
    const talk = { id: 'demo-talk-1', title: 'Why awareness', duration: 612, audioUrl: 'https://example.com/audio/k.mp3' };
    const row = {
      id: 'demo-s1', course_id: 'demo-course', order_index: 0, title: 'Session one', description: null,
      talk_id: 'demo-talk-1', meditation_id: 'demo-m1', notice: 'Not therapy.', cover_asset: null, status: 'published',
    };
    expect(rowToCourseSession(row, talk)).toEqual({
      id: 'demo-s1', courseId: 'demo-course', order: 0, title: 'Session one', description: '',
      talk, meditationId: 'demo-m1', notice: 'Not therapy.',
    });
    expect(rowToCourseSession({ ...row, talk_id: null, description: 'D', cover_asset: 'https://example.com/covers/c.png', status: 'draft' }, undefined))
      .toEqual({
        id: 'demo-s1', courseId: 'demo-course', order: 0, title: 'Session one', description: 'D',
        meditationId: 'demo-m1', notice: 'Not therapy.', coverAsset: 'https://example.com/covers/c.png', isDraft: true,
      });
  });
});

describe('assembleCourseSessions', () => {
  const session = (id: string, order: number, talkId: string | null) => ({
    id, course_id: 'c', order_index: order, title: id, description: '', talk_id: talkId,
    meditation_id: `m-${id}`, notice: 'n', cover_asset: null,
  });
  const talk = { id: 't1', title: 'T1', author: null, duration: 60, audio_url: 'https://example.com/audio/t1.mp3', cover_asset: null };

  it('orders sessions and attaches each readable talk; an unreadable talk leaves the meditation alone', () => {
    const sessions = assembleCourseSessions([session('b', 1, 't-missing'), session('a', 0, 't1')], [talk]);
    expect(sessions.map((s) => s.id)).toEqual(['a', 'b']);
    expect(sessions[0].talk?.id).toBe('t1');
    expect(sessions[1].talk).toBeUndefined();
  });

  it('leaves out a talk with no known length, which the player could not play', () => {
    for (const duration of [null, 0]) {
      const [only] = assembleCourseSessions([session('a', 0, 't1')], [{ ...talk, duration }]);
      expect(only.talk).toBeUndefined();
      expect(only.meditationId).toBe('m-a');
    }
  });
});
