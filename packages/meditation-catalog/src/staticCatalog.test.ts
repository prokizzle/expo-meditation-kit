import { parseStaticCatalog, StaticCatalogError } from './staticCatalog';

const URL = 'https://example-content.web.app/catalog.json';

const doc = {
  schema: 1,
  catalog: 'example',
  generated_at: '2026-11-05T10:00:00Z',
  meditations: [
    {
      id: 'm1', title: 'Settle', theme: 'ground', has_chunks: true, duration: 300, audio_url: null,
      cover_asset: 'covers/aa.png', mantra: null, author: 'Test Teacher', ambient_url: null, ambient_label: null,
    },
  ],
  chunks: [
    { id: 'c1', meditation_id: 'm1', order_index: 0, function: 'opening', audio_url: 'audio/11.mp3', duration: 120 },
    { id: 'c2', meditation_id: 'm1', order_index: 1, function: 'closing', audio_url: 'audio/22.mp3', duration: 180 },
  ],
  courses: [
    { id: 'k1', title: 'Week one', meditation_ids: ['m1'], description: null, cover_asset: null, sort_order: 1, published_at: '2026-10-01T00:00:00Z' },
  ],
  talks: [{ id: 't1', title: 'Why', author: 'Test Teacher', duration: 90, audio_url: 'audio/33.mp3', cover_asset: null }],
  course_sessions: [
    { id: 's1', course_id: 'k1', order_index: 0, title: 'Day 1', description: null, talk_id: 't1', meditation_id: 'm1', notice: '', cover_asset: 'covers/bb.png' },
  ],
};

describe('the static Example catalog (goodparts-dfkb)', () => {
  it('resolves every relative audio and cover path against the catalog URL', () => {
    const catalog = parseStaticCatalog(doc, URL);
    expect(catalog.chunks.map((c) => c.audio_url)).toEqual([
      'https://example-content.web.app/audio/11.mp3',
      'https://example-content.web.app/audio/22.mp3',
    ]);
    expect(catalog.meditations[0].cover_asset).toBe('https://example-content.web.app/covers/aa.png');
    expect(catalog.talks[0].audio_url).toBe('https://example-content.web.app/audio/33.mp3');
    expect(catalog.courseSessions[0].cover_asset).toBe('https://example-content.web.app/covers/bb.png');
    expect(catalog.courses[0].cover_asset).toBeNull();
  });

  it('keeps an absolute URL as it is, and resolves against a local host too', () => {
    const local = parseStaticCatalog(
      { ...doc, talks: [{ ...doc.talks[0], audio_url: 'https://cdn.example/x.mp3' }] },
      'http://127.0.0.1:5000/catalog.json',
    );
    expect(local.talks[0].audio_url).toBe('https://cdn.example/x.mp3');
    expect(local.chunks[0].audio_url).toBe('http://127.0.0.1:5000/audio/11.mp3');
  });

  it('gives each chunk no text: the app never shows a transcript, and the catalog carries none', () => {
    expect(parseStaticCatalog(doc, URL).chunks.map((c) => c.text)).toEqual([null, null]);
  });

  it('carries no status: everything published is in the catalog, and nothing else', () => {
    const catalog = parseStaticCatalog(doc, URL);
    for (const row of [...catalog.meditations, ...catalog.courses, ...catalog.talks, ...catalog.courseSessions]) {
      expect(row).not.toHaveProperty('status');
    }
  });

  it('refuses a document of another catalog, or of none: a wrong hosting URL must not pass as Example', () => {
    expect(() => parseStaticCatalog({ ...doc, catalog: 'becomingone' }, URL)).toThrow(/catalog must be example/);
    const { catalog: _catalog, ...unnamed } = doc;
    expect(() => parseStaticCatalog(unnamed, URL)).toThrow(/catalog must be example/);
  });

  it('refuses a chunk or talk without audio: the writer guarantees it, so its absence is a publish error', () => {
    expect(() => parseStaticCatalog({ ...doc, chunks: [{ ...doc.chunks[0], audio_url: null }] }, URL)).toThrow(/chunks c1 has no audio_url/);
    expect(() => parseStaticCatalog({ ...doc, talks: [{ ...doc.talks[0], audio_url: '' }] }, URL)).toThrow(/talks t1 has no audio_url/);
    const { audio_url: _audio, ...noAudio } = doc.talks[0];
    expect(() => parseStaticCatalog({ ...doc, talks: [noAudio] }, URL)).toThrow(StaticCatalogError);
  });

  it('refuses any other schema, a non-object, or a missing table', () => {
    expect(() => parseStaticCatalog({ ...doc, schema: 2 }, URL)).toThrow(StaticCatalogError);
    expect(() => parseStaticCatalog(null, URL)).toThrow(StaticCatalogError);
    expect(() => parseStaticCatalog('{}', URL)).toThrow(StaticCatalogError);
    const { talks: _talks, ...noTalks } = doc;
    expect(() => parseStaticCatalog(noTalks, URL)).toThrow(/talks/);
  });

  it('refuses a row without an id, so a half-written catalog never reaches the screens', () => {
    expect(() => parseStaticCatalog({ ...doc, chunks: [{ ...doc.chunks[0], id: 7 }] }, URL)).toThrow(/chunks/);
    expect(() => parseStaticCatalog({ ...doc, chunks: ['x'] }, URL)).toThrow(/chunks/);
  });
});
