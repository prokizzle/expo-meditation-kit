import { parseStaticCatalog } from './staticCatalog';
import { type ChunkFloor, createStaticContent } from './staticContent';

const URL = 'https://example-content.web.app/catalog.json';
const doc = {
  schema: 1, catalog: 'example', generated_at: 'now',
  meditations: [
    { id: 'm1', title: 'Settle', theme: 'ground', has_chunks: true, duration: 300, audio_url: null, cover_asset: 'covers/aa.png', mantra: null, author: 'Test Teacher', ambient_url: null, ambient_label: null },
    { id: 'm2', title: 'Whole', theme: 'rest', has_chunks: false, duration: 420, audio_url: 'audio/m2.mp3', cover_asset: null, mantra: 'ease', author: null, ambient_url: null, ambient_label: null },
  ],
  chunks: [
    { id: 'c2', meditation_id: 'm1', order_index: 1, function: 'closing', audio_url: 'audio/22.mp3', duration: 180 },
    { id: 'c1', meditation_id: 'm1', order_index: 0, function: 'opening', audio_url: 'audio/11.mp3', duration: 120 },
  ],
  courses: [
    { id: 'k2', title: 'Week two', meditation_ids: ['m2'], description: null, cover_asset: null, sort_order: 2, published_at: '2026-10-08T00:00:00Z' },
    { id: 'k1', title: 'Week one', meditation_ids: ['m1'], description: 'Start here', cover_asset: 'covers/k1.png', sort_order: 1, published_at: '2026-10-01T00:00:00Z' },
  ],
  talks: [{ id: 't1', title: 'Why', author: 'Test Teacher', duration: 90, audio_url: 'audio/33.mp3', cover_asset: null }],
  course_sessions: [
    { id: 's2', course_id: 'k1', order_index: 1, title: 'Day 2', description: null, talk_id: null, meditation_id: 'm1', notice: '', cover_asset: null },
    { id: 's1', course_id: 'k1', order_index: 0, title: 'Day 1', description: 'First', talk_id: 't1', meditation_id: 'm1', notice: 'Sit', cover_asset: 'covers/bb.png' },
  ],
};

const noFloor: ChunkFloor = { floorMs: null, minGapMs: 0, bellReserveMs: 0 };
const exampleFloor: ChunkFloor = { floorMs: 600_000, minGapMs: 0, bellReserveMs: 0 };
const content = (floor: ChunkFloor = exampleFloor) => createStaticContent(async () => parseStaticCatalog(doc, URL), floor);

describe('content read from the static catalog (goodparts-dfkb)', () => {
  it('lists meditations in the app shape, floored like the Supabase read (SAT-143)', async () => {
    const list = await content().listMeditations();
    expect(list.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(list[0]).toMatchObject({ title: 'Settle', hasChunks: true, duration: 600, coverAsset: 'https://example-content.web.app/covers/aa.png' });
    expect(list[1]).toMatchObject({ hasChunks: false, duration: 420, audioUrl: 'https://example-content.web.app/audio/m2.mp3' });
    expect((await content(noFloor).listMeditations())[0].duration).toBe(300);
  });

  it('reads one meditation, floored, and null for an unknown id', async () => {
    expect(await content().getMeditation('m1')).toMatchObject({ id: 'm1', duration: 600 });
    expect(await content().getMeditation('nope')).toBeNull();
  });

  it('orders a meditation’s chunks by order_index with no transcript', async () => {
    const chunks = await content().getChunksForMeditation('m1');
    expect(chunks.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(chunks[0]).toMatchObject({ audioUrl: 'https://example-content.web.app/audio/11.mp3', duration: 120 });
    expect(await content().getChunksForMeditation('m2')).toEqual([]);
  });

  it('lists courses, and reads one or null', async () => {
    const courses = await content().listCourses();
    expect(courses.map((c) => c.id).sort()).toEqual(['k1', 'k2']);
    expect(await content().getCourse('k1')).toMatchObject({ title: 'Week one', coverAsset: 'https://example-content.web.app/covers/k1.png' });
    expect(await content().getCourse('nope')).toBeNull();
  });

  it('assembles a course’s sessions in order, each with its talk (SAT-130)', async () => {
    const sessions = await content().listCourseSessions('k1');
    expect(sessions.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(sessions[0].talk).toMatchObject({ id: 't1', audioUrl: 'https://example-content.web.app/audio/33.mp3' });
    expect(sessions[1].talk).toBeUndefined();
    expect(await content().listCourseSessions('k2')).toEqual([]);
  });

  it('reads one talk, and null for an unknown id', async () => {
    expect(await content().getTalk('t1')).toMatchObject({ title: 'Why', duration: 90 });
    expect(await content().getTalk('nope')).toBeNull();
  });

  it('passes a failed catalog read on to the screen', async () => {
    const failing = createStaticContent(async () => { throw new Error('offline'); }, exampleFloor);
    await expect(failing.listCourses()).rejects.toThrow('offline');
  });
});
