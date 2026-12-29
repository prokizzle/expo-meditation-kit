import type { Chunk } from '@prokizzle/meditation-catalog';
import { type SignBatch, createCatalogAudioSigner, parseCatalogAudioRef } from './index';
import { resolveChunkSpecs } from './resolveChunkSpecs';

/** The wiring the README's "Signed audio from a private bucket" example documents. */
async function readmeLoad(signer: ReturnType<typeof createCatalogAudioSigner>, chunks: readonly Chunk[]) {
  const resolveDeps = {
    resolve: (v: string) => (parseCatalogAudioRef(v) ? signer.signOne(v) : Promise.resolve(v)),
    forget: signer.forget,
    report: () => {},
    reportMissing: () => {},
  };
  const audio = chunks.map((c) => c.audioUrl);
  await signer.signAll(audio).catch(() => {}); // one call per bucket; chunks that miss are signed again below
  return resolveChunkSpecs(chunks, resolveDeps);
}

const chunk = (id: string, audioUrl: string): Chunk => ({
  id,
  meditationId: 'med-1',
  order: 0,
  function: 'body',
  text: '',
  audioUrl,
  duration: 10,
});

function countingSigner() {
  const calls: string[][] = [];
  const sign: SignBatch = async (bucket, keys) => {
    calls.push([...keys]);
    return keys.map((key) => ({ path: key, signedUrl: `https://cdn.test/${bucket}/${key}?t=1`, error: null }));
  };
  return { sign, calls };
}

describe('README signed-audio wiring', () => {
  const chunks = [
    chunk('a', 'storage://catalog-audio/a.mp3'),
    chunk('plain', 'https://cdn.test/plain.mp3'),
    chunk('b', 'storage://catalog-audio/b.mp3'),
  ];

  it('loads a session whose audio mixes storage refs and plain URLs', async () => {
    const { sign } = countingSigner();
    const specs = await readmeLoad(createCatalogAudioSigner(sign, () => 0), chunks);
    expect(specs.map((s) => s.url)).toEqual([
      'https://cdn.test/catalog-audio/a.mp3?t=1',
      'https://cdn.test/plain.mp3',
      'https://cdn.test/catalog-audio/b.mp3?t=1',
    ]);
  });

  it('signs again, in one call per bucket, when the session is re-signed', async () => {
    const { sign, calls } = countingSigner();
    const signer = createCatalogAudioSigner(sign, () => 0);
    await readmeLoad(signer, chunks);
    signer.forget(chunks.map((c) => c.audioUrl));
    const specs = await readmeLoad(signer, chunks);
    expect(calls).toEqual([
      ['a.mp3', 'b.mp3'],
      ['a.mp3', 'b.mp3'],
    ]);
    expect(specs).toHaveLength(3);
  });

  it('signs a bucket in one call even though chunks resolve in parallel', async () => {
    const { sign, calls } = countingSigner();
    await readmeLoad(createCatalogAudioSigner(sign, () => 0), chunks);
    expect(calls).toEqual([['a.mp3', 'b.mp3']]);
  });
});
