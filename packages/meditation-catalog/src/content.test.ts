import { createCatalogContent } from './content';
import { NO_FLOOR, STANDARD_FLOOR } from './floor';
import { parseCatalog } from './parse';
import type { ChunkFloor } from './floor';

const URL = 'https://example.com/catalog.json';
const doc = {
  schema: 1, catalog: 'demo', generated_at: 'now',
  meditations: [
    { id: 'demo-m1', title: 'Settle', theme: 'ground', has_chunks: true, duration: 300, audio_url: null, cover_asset: 'covers/aa.png', mantra: null, author: 'Test Teacher', ambient_url: null, ambient_label: null },
    { id: 'demo-m2', title: 'Whole', theme: 'rest', has_chunks: false, duration: 420, audio_url: 'audio/m2.mp3', cover_asset: null, mantra: 'ease', author: null, ambient_url: null, ambient_label: null },
  ],
  chunks: [
    { id: 'demo-c2', meditation_id: 'demo-m1', order_index: 1, function: 'closing', audio_url: 'audio/22.mp3', duration: 180 },
    { id: 'demo-c1', meditation_id: 'demo-m1', order_index: 0, function: 'intro', audio_url: 'audio/11.mp3', duration: 120 },
  ],
  courses: [
    { id: 'demo-k2', title: 'Week two', meditation_ids: ['demo-m2'], description: null, cover_asset: null, sort_order: 2, published_at: '2026-10-08T00:00:00Z' },
    { id: 'demo-k1', title: 'Week one', meditation_ids: ['demo-m1'], description: 'Start here', cover_asset: 'covers/k1.png', sort_order: 1, published_at: '2026-10-01T00:00:00Z' },
  ],
  talks: [{ id: 'demo-t1', title: 'Why', author: 'Test Teacher', duration: 90, audio_url: 'audio/33.mp3', cover_asset: null }],
  course_sessions: [
    { id: 'demo-s2', course_id: 'demo-k1', order_index: 1, title: 'Day 2', description: null, talk_id: null, meditation_id: 'demo-m1', notice: '', cover_asset: null },
    { id: 'demo-s1', course_id: 'demo-k1', order_index: 0, title: 'Day 1', description: 'First', talk_id: 'demo-t1', meditation_id: 'demo-m1', notice: 'Sit', cover_asset: 'covers/bb.png' },
  ],
};

const noFloor: ChunkFloor = NO_FLOOR;
const tenMinuteFloor: ChunkFloor = { floorMs: 600_000, minGapMs: 0, bellReserveMs: 0 };
const content = (floor: ChunkFloor = tenMinuteFloor) => createCatalogContent(async () => parseCatalog(doc, URL, { catalog: 'demo' }), floor);

describe('content read from a catalog', () => {
  it('lists meditations in the app shape, floored by the floor it is given', async () => {
    const list = await content().listMeditations();
    expect(list.map((m) => m.id)).toEqual(['demo-m1', 'demo-m2']);
    expect(list[0]).toMatchObject({ title: 'Settle', hasChunks: true, duration: 600, coverAsset: 'https://example.com/covers/aa.png' });
    expect(list[1]).toMatchObject({ hasChunks: false, duration: 420, audioUrl: 'https://example.com/audio/m2.mp3' });
    expect((await content(noFloor).listMeditations())[0].duration).toBe(300);
  });

  it('reads one meditation, floored, and null for an unknown id', async () => {
    expect(await content().getMeditation('demo-m1')).toMatchObject({ id: 'demo-m1', duration: 600 });
    expect(await content().getMeditation('nope')).toBeNull();
  });

  it('orders a meditation’s chunks by order_index with no transcript', async () => {
    const chunks = await content().getChunksForMeditation('demo-m1');
    expect(chunks.map((c) => c.id)).toEqual(['demo-c1', 'demo-c2']);
    expect(chunks[0]).toMatchObject({ audioUrl: 'https://example.com/audio/11.mp3', duration: 120 });
    expect(await content().getChunksForMeditation('demo-m2')).toEqual([]);
  });

  it('lists courses, and reads one or null', async () => {
    const courses = await content().listCourses();
    expect(courses.map((c) => c.id).sort()).toEqual(['demo-k1', 'demo-k2']);
    expect(await content().getCourse('demo-k1')).toMatchObject({ title: 'Week one', coverAsset: 'https://example.com/covers/k1.png' });
    expect(await content().getCourse('nope')).toBeNull();
  });

  it('assembles a course’s sessions in order, each with its talk', async () => {
    const sessions = await content().listCourseSessions('demo-k1');
    expect(sessions.map((s) => s.id)).toEqual(['demo-s1', 'demo-s2']);
    expect(sessions[0].talk).toMatchObject({ id: 'demo-t1', audioUrl: 'https://example.com/audio/33.mp3' });
    expect(sessions[1].talk).toBeUndefined();
    expect(await content().listCourseSessions('demo-k2')).toEqual([]);
  });

  it('reads one talk, and null for an unknown id', async () => {
    expect(await content().getTalk('demo-t1')).toMatchObject({ title: 'Why', duration: 90 });
    expect(await content().getTalk('nope')).toBeNull();
  });

  it('passes a failed catalog read on to the screen', async () => {
    const failing = createCatalogContent(async () => { throw new Error('offline'); }, tenMinuteFloor);
    await expect(failing.listCourses()).rejects.toThrow('offline');
  });

  it('floors with the standard preset: speech, gaps and the closing bell room', async () => {
    const list = await content(STANDARD_FLOOR).listMeditations();
    expect(list[0].duration).toBe(600);
    expect(list[1].duration).toBe(420);
  });
});
