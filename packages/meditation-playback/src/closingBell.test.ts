import { CLOSING_BELL_CHUNK_ID, bellOf, closingBellFor, sessionBell, spokenChunkCount, withClosingBell } from './closingBell';

const bell = { url: 'file:///cache/closing-bell.mp3', durationMs: 8000 };
const spoken = [
  { id: 'c1', url: 'https://example.test/1.mp3', durationMs: 60_000, function: 'intro' as const },
  { id: 'c2', url: 'https://example.test/2.mp3', durationMs: 90_000, function: 'closing' as const },
];

describe('the closing bell (SAT-146)', () => {
  it('rings after the last spoken chunk, as one more chunk', () => {
    const specs = withClosingBell(spoken, bell);
    expect(specs.map((c) => c.id)).toEqual(['c1', 'c2', CLOSING_BELL_CHUNK_ID]);
    expect(specs.at(-1)).toEqual({ id: CLOSING_BELL_CHUNK_ID, url: bell.url, durationMs: 8000, function: 'closing' });
    expect(spokenChunkCount(specs)).toBe(2);
  });

  it('adds nothing without a bell, or to a session with nothing to play', () => {
    expect(withClosingBell(spoken, null)).toEqual(spoken);
    expect(withClosingBell([], bell)).toEqual([]);
  });

  it('is never asked for a talk, nor without a finder (BecomingOne)', async () => {
    const find = jest.fn(async () => bell);
    expect(await closingBellFor('talk', find)).toBeNull();
    expect(find).not.toHaveBeenCalled();
    expect(await closingBellFor(undefined, undefined)).toBeNull();
    expect(await closingBellFor(undefined, find)).toEqual(bell);
  });

  it('never fails the session: a finder that throws or returns an unusable bell rings none', async () => {
    expect(await closingBellFor(undefined, async () => {
      throw new Error('asset');
    })).toBeNull();
    expect(await closingBellFor(undefined, async () => ({ url: '', durationMs: 8000 }))).toBeNull();
    expect(await closingBellFor(undefined, async () => ({ url: bell.url, durationMs: 0 }))).toBeNull();
    expect(await closingBellFor(undefined, async () => ({ url: bell.url, durationMs: Number.NaN }))).toBeNull();
    expect(await closingBellFor(undefined, async () => null)).toBeNull();
  });
});

describe('a reopened session keeps the bell it loaded (review of #1225)', () => {
  it('reads the bell back from the loaded chunks, or none', () => {
    expect(bellOf(withClosingBell(spoken, bell))).toEqual(bell);
    expect(bellOf(spoken)).toBeNull();
  });

  it('uses the loaded session\'s bell and never re-reads the setting for it', async () => {
    const find = jest.fn(async () => null);
    expect(await sessionBell(undefined, find, withClosingBell(spoken, bell))).toEqual(bell);
    expect(await sessionBell(undefined, jest.fn(async () => bell), spoken)).toBeNull();
    expect(find).not.toHaveBeenCalled();
  });

  it('reads the setting for a session not loaded yet', async () => {
    expect(await sessionBell(undefined, async () => bell, undefined)).toEqual(bell);
    expect(await sessionBell('talk', async () => bell, undefined)).toBeNull();
  });
});
