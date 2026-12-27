import { CatalogError, parseCatalog } from './parse';

const URL = 'https://example.com/catalog.json';
const SHA = 'a'.repeat(64);
const OPTIONS = { catalog: 'demo' };

const doc = {
  schema: 1,
  catalog: 'demo',
  generated_at: '2026-11-05T10:00:00Z',
  meditations: [
    {
      id: 'demo-m1', title: 'Settle', theme: 'ground', has_chunks: true, duration: 300, audio_url: null,
      cover_asset: 'covers/aa.png', mantra: null, author: 'Test Teacher', ambient_url: null, ambient_label: null,
    },
  ],
  chunks: [
    { id: 'demo-c1', meditation_id: 'demo-m1', order_index: 0, function: 'intro', audio_url: 'audio/11.mp3', duration: 120 },
    { id: 'demo-c2', meditation_id: 'demo-m1', order_index: 1, function: 'closing', audio_url: 'audio/22.mp3', duration: 180 },
  ],
  courses: [
    { id: 'demo-k1', title: 'Week one', meditation_ids: ['demo-m1'], description: null, cover_asset: null, sort_order: 1, published_at: '2026-10-01T00:00:00Z' },
  ],
  talks: [{ id: 'demo-t1', title: 'Why', author: 'Test Teacher', duration: 90, audio_url: 'audio/33.mp3', cover_asset: null }],
  course_sessions: [
    { id: 'demo-s1', course_id: 'demo-k1', order_index: 0, title: 'Day 1', description: null, talk_id: 'demo-t1', meditation_id: 'demo-m1', notice: '', cover_asset: 'covers/bb.png' },
  ],
};

describe('parsing a catalog document', () => {
  it('resolves every relative audio and cover path against the catalog URL', () => {
    const catalog = parseCatalog(doc, URL, OPTIONS);
    expect(catalog.chunks.map((c) => c.audio_url)).toEqual([
      'https://example.com/audio/11.mp3',
      'https://example.com/audio/22.mp3',
    ]);
    expect(catalog.meditations[0].cover_asset).toBe('https://example.com/covers/aa.png');
    expect(catalog.talks[0].audio_url).toBe('https://example.com/audio/33.mp3');
    expect(catalog.courseSessions[0].cover_asset).toBe('https://example.com/covers/bb.png');
    expect(catalog.courses[0].cover_asset).toBeNull();
  });

  it('keeps an absolute URL as it is, and resolves against a local host too', () => {
    const local = parseCatalog(
      { ...doc, talks: [{ ...doc.talks[0], audio_url: 'https://cdn.example/x.mp3' }] },
      'http://127.0.0.1:5000/catalog.json',
      OPTIONS,
    );
    expect(local.talks[0].audio_url).toBe('https://cdn.example/x.mp3');
    expect(local.chunks[0].audio_url).toBe('http://127.0.0.1:5000/audio/11.mp3');
  });

  it('gives each chunk no text: the app never shows a transcript, and the catalog carries none', () => {
    expect(parseCatalog(doc, URL, OPTIONS).chunks.map((c) => c.text)).toEqual([null, null]);
  });

  it('carries no status: everything published is in the catalog, and nothing else', () => {
    const catalog = parseCatalog(doc, URL, OPTIONS);
    for (const row of [...catalog.meditations, ...catalog.courses, ...catalog.talks, ...catalog.courseSessions]) {
      expect(row).not.toHaveProperty('status');
    }
  });

  it('refuses a document of another catalog, or of none: a wrong hosting URL must not pass as another catalog', () => {
    expect(() => parseCatalog({ ...doc, catalog: 'other' }, URL, OPTIONS)).toThrow(/catalog must be demo/);
    const { catalog: _catalog, ...unnamed } = doc;
    expect(() => parseCatalog(unnamed, URL, OPTIONS)).toThrow(/catalog must be demo/);
  });

  it('refuses a chunk or talk without audio: the writer guarantees it, so its absence is a publish error', () => {
    expect(() => parseCatalog({ ...doc, chunks: [{ ...doc.chunks[0], audio_url: null }] }, URL, OPTIONS)).toThrow(/chunks demo-c1 has no audio_url/);
    expect(() => parseCatalog({ ...doc, talks: [{ ...doc.talks[0], audio_url: '' }] }, URL, OPTIONS)).toThrow(/talks demo-t1 has no audio_url/);
    const { audio_url: _audio, ...noAudio } = doc.talks[0];
    expect(() => parseCatalog({ ...doc, talks: [noAudio] }, URL, OPTIONS)).toThrow(CatalogError);
  });

  it('refuses any other schema, a non-object, or a missing table', () => {
    expect(() => parseCatalog({ ...doc, schema: 2 }, URL, OPTIONS)).toThrow(CatalogError);
    expect(() => parseCatalog(null, URL, OPTIONS)).toThrow(CatalogError);
    expect(() => parseCatalog('{}', URL, OPTIONS)).toThrow(CatalogError);
    const { talks: _talks, ...noTalks } = doc;
    expect(() => parseCatalog(noTalks, URL, OPTIONS)).toThrow(/talks/);
  });

  it('refuses a row without an id, so a half-written catalog never reaches the screens', () => {
    expect(() => parseCatalog({ ...doc, chunks: [{ ...doc.chunks[0], id: 7 }] }, URL, OPTIONS)).toThrow(/chunks/);
    expect(() => parseCatalog({ ...doc, chunks: ['x'] }, URL, OPTIONS)).toThrow(/chunks/);
  });

  it('accepts the catalog name it is given', () => {
    expect(parseCatalog({ ...doc, catalog: 'demo' }, URL, { catalog: 'demo' }).meditations).toHaveLength(1);
  });

  it('refuses a different catalog name', () => {
    expect(() => parseCatalog({ ...doc, catalog: 'other' }, URL, { catalog: 'demo' })).toThrow('catalog: catalog must be demo');
  });

  it('reads another catalog name when told to', () => {
    expect(parseCatalog({ ...doc, catalog: 'other' }, URL, { catalog: 'other' }).meditations).toHaveLength(1);
  });

  it('names its errors CatalogError, with a catalog: prefix', () => {
    expect(() => parseCatalog(null, URL, OPTIONS)).toThrow(CatalogError);
    expect(() => parseCatalog(null, URL, OPTIONS)).toThrow('catalog: not an object');
  });

  it('resolves relative paths against a file:// catalog url', () => {
    const c = parseCatalog(
      { ...doc, chunks: [{ ...doc.chunks[0], audio_url: `audio/${SHA}.mp3` }, doc.chunks[1]] },
      'file:///data/catalog/catalog.json',
      { catalog: 'demo' },
    );
    expect(c.chunks[0].audio_url).toBe(`file:///data/catalog/audio/${SHA}.mp3`);
    expect(c.meditations[0].cover_asset).toBe('file:///data/catalog/covers/aa.png');
  });
});
