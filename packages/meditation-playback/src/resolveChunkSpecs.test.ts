import { ChunkResolveError, resolveChunkSpecs } from './resolveChunkSpecs';
import type { Chunk } from '@prokizzle/meditation-catalog';

const chunk = (id: string, order: number, audioUrl = `storage://b/${id}.mp3`): Chunk => ({
  id,
  meditationId: 'med-1',
  order,
  function: id === 'closing' ? 'closing' : 'body',
  text: '',
  audioUrl,
  duration: 10,
});

function deps(resolve: (url: string) => Promise<string>) {
  return { resolve: jest.fn(resolve), forget: jest.fn(), report: jest.fn(), reportMissing: jest.fn() };
}

describe('resolveChunkSpecs', () => {
  it('turns every chunk into a spec, in order, with its duration in ms', async () => {
    const d = deps(async (url) => `https://signed/${url}`);
    const specs = await resolveChunkSpecs([chunk('a', 0), chunk('closing', 1)], d);
    expect(specs).toEqual([
      { id: 'a', url: 'https://signed/storage://b/a.mp3', durationMs: 10_000, function: 'body' },
      { id: 'closing', url: 'https://signed/storage://b/closing.mp3', durationMs: 10_000, function: 'closing' },
    ]);
    expect(d.report).not.toHaveBeenCalled();
  });

  it('skips a chunk that has no audio at all, and reports it rather than turning it into silence unseen', async () => {
    const d = deps(async (url) => url);
    const noUrl = { ...chunk('c', 2), audioUrl: undefined as unknown as string };
    const specs = await resolveChunkSpecs([chunk('a', 0), chunk('b', 1, ''), noUrl], d);
    expect(specs.map((s) => s.id)).toEqual(['a']);
    expect(d.reportMissing).toHaveBeenCalledTimes(1);
    expect(jest.mocked(d.reportMissing).mock.calls[0][0].map((c: Chunk) => c.id)).toEqual(['b', 'c']);
  });

  it('reports nothing missing when every chunk has audio', async () => {
    const d = deps(async (url) => url);
    await resolveChunkSpecs([chunk('a', 0)], d);
    expect(d.reportMissing).not.toHaveBeenCalled();
  });

  it('signs a chunk again once, forgetting its cached URL, before giving up', async () => {
    let calls = 0;
    const d = deps(async (url) => {
      calls += 1;
      if (calls === 1) throw new Error('expired');
      return `https://signed/${url}`;
    });
    const specs = await resolveChunkSpecs([chunk('closing', 0)], d);
    expect(specs).toHaveLength(1);
    expect(d.forget).toHaveBeenCalledWith(['storage://b/closing.mp3']);
    expect(d.resolve).toHaveBeenCalledTimes(2);
    expect(d.report).not.toHaveBeenCalled();
  });

  it('fails the whole session, naming the chunk, when the retry fails too: never silence', async () => {
    const d = deps(async (url) => {
      if (url.includes('closing')) throw new Error('refused');
      return url;
    });
    const result = resolveChunkSpecs([chunk('a', 0), chunk('closing', 1)], d);
    await expect(result).rejects.toBeInstanceOf(ChunkResolveError);
    await expect(result).rejects.toMatchObject({ chunkId: 'closing' });
    expect(d.report).toHaveBeenCalledTimes(1);
    expect(d.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ id: 'closing' }));
  });
});
