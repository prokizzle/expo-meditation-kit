import {
  SIGNED_URL_MIN_REMAINING_MS,
  SIGNED_URL_TTL_SECONDS,
  type SignBatch,
  canResignAudio,
  createCatalogAudioSigner,
  parseCatalogAudioRef,
} from './index';

const REF_A = 'storage://catalog-audio/tracks/a.mp3';
const REF_B = 'storage://catalog-audio/tracks/b.mp3';
const REF_OTHER = 'storage://other-bucket/c.mp3';

function fakeSigner() {
  let minted = 0;
  const calls: { bucket: string; keys: string[]; ttl: number }[] = [];
  const sign: SignBatch = async (bucket, keys, ttl) => {
    calls.push({ bucket, keys: [...keys], ttl });
    return keys.map((key) =>
      key.endsWith('missing.mp3')
        ? { path: key, signedUrl: null, error: 'Object not found' }
        : { path: key, signedUrl: `https://cdn.test/${bucket}/${key}?token=t${++minted}`, error: null },
    );
  };
  return { sign, calls };
}

describe('parseCatalogAudioRef', () => {
  it('reads the bucket and object key of a storage ref', () => {
    expect(parseCatalogAudioRef(REF_A)).toEqual({ bucket: 'catalog-audio', key: 'tracks/a.mp3' });
  });

  it('returns null for every other value', () => {
    for (const other of [
      'https://cdn.test/a.mp3',
      'audio/a.mp3',
      'storage://',
      'storage://bucket-only',
      'storage://bucket/',
      'storage:///key.mp3',
      '',
    ]) {
      expect(parseCatalogAudioRef(other)).toBeNull();
    }
  });
});

describe('createCatalogAudioSigner', () => {
  it('signs every ref of a bucket in one call, for six hours, and ignores other values', async () => {
    const { sign, calls } = fakeSigner();
    const signer = createCatalogAudioSigner(sign, () => 0);
    const urls = await signer.signAll([REF_A, REF_B, REF_A, 'https://cdn.test/plain.mp3']);
    expect(calls).toEqual([{ bucket: 'catalog-audio', keys: ['tracks/a.mp3', 'tracks/b.mp3'], ttl: SIGNED_URL_TTL_SECONDS }]);
    expect(SIGNED_URL_TTL_SECONDS).toBe(6 * 60 * 60);
    expect(urls.get(REF_A)).toMatch(/token=t\d$/);
    expect(urls.has('https://cdn.test/plain.mp3')).toBe(false);
  });

  it('makes one call per bucket', async () => {
    const { sign, calls } = fakeSigner();
    const urls = await createCatalogAudioSigner(sign, () => 0).signAll([REF_A, REF_OTHER]);
    expect(calls.map((c) => c.bucket)).toEqual(['catalog-audio', 'other-bucket']);
    expect(urls.size).toBe(2);
  });

  it('reuses a URL while more than an hour is left, so URL-keyed caches keep hitting', async () => {
    let now = 0;
    const { sign, calls } = fakeSigner();
    const signer = createCatalogAudioSigner(sign, () => now);
    const first = (await signer.signAll([REF_A])).get(REF_A);
    expect(SIGNED_URL_MIN_REMAINING_MS).toBe(60 * 60 * 1000);
    now = SIGNED_URL_TTL_SECONDS * 1000 - SIGNED_URL_MIN_REMAINING_MS - 1;
    expect((await signer.signAll([REF_A])).get(REF_A)).toBe(first);
    expect(calls).toHaveLength(1);
    now += 2;
    expect((await signer.signAll([REF_A])).get(REF_A)).not.toBe(first);
    expect(calls).toHaveLength(2);
  });

  it('signs again after forget, which a failed load uses to re-sign once', async () => {
    const { sign, calls } = fakeSigner();
    const signer = createCatalogAudioSigner(sign, () => 0);
    const first = await signer.signOne(REF_A);
    signer.forget([REF_A]);
    expect(await signer.signOne(REF_A)).not.toBe(first);
    expect(calls).toHaveLength(2);
  });

  it('leaves out an object it could not sign, and signOne rejects for it', async () => {
    const { sign } = fakeSigner();
    const signer = createCatalogAudioSigner(sign, () => 0);
    const missing = 'storage://catalog-audio/tracks/missing.mp3';
    expect((await signer.signAll([REF_A, missing])).has(missing)).toBe(false);
    await expect(signer.signOne(missing)).rejects.toThrow('Could not sign catalog audio');
    await expect(signer.signOne('https://cdn.test/plain.mp3')).rejects.toThrow('Not a catalog audio ref');
  });

  it('caches nothing when the batch call itself fails', async () => {
    let fail = true;
    const signer = createCatalogAudioSigner(
      async (_bucket, keys) => {
        if (fail) throw new Error('network');
        return keys.map((key) => ({ path: key, signedUrl: `https://cdn.test/${key}?token=ok`, error: null }));
      },
      () => 0,
    );
    await expect(signer.signAll([REF_A])).rejects.toThrow('network');
    fail = false;
    expect(await signer.signOne(REF_A)).toBe('https://cdn.test/tracks/a.mp3?token=ok');
  });

  it('ignores a result with no path, and runs on the real clock by default', async () => {
    const signer = createCatalogAudioSigner(async () => [{ path: null, signedUrl: 'https://cdn.test/stray', error: null }]);
    expect((await signer.signAll([REF_A])).size).toBe(0);
  });

  it('fits the resolve and forget seams of resolveChunkSpecs', async () => {
    const { sign } = fakeSigner();
    const signer = createCatalogAudioSigner(sign, () => 0);
    const resolve: (url: string) => Promise<string> = signer.signOne;
    const forget: (urls: readonly string[]) => void = signer.forget;
    await expect(resolve(REF_A)).resolves.toMatch(/^https:/);
    expect(() => forget([REF_A])).not.toThrow();
  });
});

describe('canResignAudio', () => {
  it('is true for a session with any storage ref', () => {
    expect(canResignAudio(['https://cdn.test/intro.mp3', REF_A])).toBe(true);
  });

  it('is false for audio that is not signed per session', () => {
    expect(canResignAudio(['https://cdn.test/a.mp3'])).toBe(false);
    expect(canResignAudio([])).toBe(false);
  });
});
