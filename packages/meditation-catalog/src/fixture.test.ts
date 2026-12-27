import fixture from '../fixtures/catalog.json';
import { createCatalogContent } from './content';
import { STANDARD_FLOOR } from './floor';
import { parseCatalog } from './parse';

const CATALOG_URL = 'https://example.com/catalog.json';
const options = { catalog: 'demo' };

describe('the shared Meditation Studio fixture', () => {
  it('parses the shared Meditation Studio fixture', () => {
    const c = parseCatalog(fixture, CATALOG_URL, options);
    expect(c.meditations.length).toBeGreaterThan(0);
    expect(c.chunks.every((ch) => ['intro', 'body', 'rescue', 'closing'].includes(ch.function))).toBe(true);
  });

  it('holds a chunked and a whole meditation, a course, and a session with a talk', () => {
    const c = parseCatalog(fixture, CATALOG_URL, options);
    expect(c.meditations.map((m) => m.has_chunks).sort()).toEqual([false, true]);
    expect(c.courses).toHaveLength(1);
    expect(c.courseSessions).toHaveLength(1);
    expect(c.talks).toHaveLength(1);
  });

  it('resolves every asset path to an absolute url', () => {
    const c = parseCatalog(fixture, CATALOG_URL, options);
    const urls = [
      ...c.chunks.map((r) => r.audio_url),
      ...c.talks.map((r) => r.audio_url),
      ...c.meditations.flatMap((r) => [r.audio_url, r.cover_asset]),
    ].filter((u): u is string => u !== null);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => /^https:\/\/example\.com\/(audio|covers)\/[0-9a-f]{64}\.(mp3|png)$/.test(u))).toBe(true);
  });

  it('reads through the content api with the standard floor', async () => {
    const content = createCatalogContent(async () => parseCatalog(fixture, CATALOG_URL, options), STANDARD_FLOOR);
    const list = await content.listMeditations();
    const chunked = list.find((m) => m.hasChunks);
    expect(chunked?.duration).toBeGreaterThanOrEqual(600);
    const sessions = await content.listCourseSessions('demo-course-foundations');
    expect(sessions[0]?.talk?.id).toBe('demo-talk-why');
  });
});
