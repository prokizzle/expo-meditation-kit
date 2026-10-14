import { isArtworkUrl, resolveArtworkUrl, sessionArtworkUrl } from './artworkUrl';

describe('isArtworkUrl', () => {
  it('accepts https and file URLs, the two the native engines load', () => {
    expect(isArtworkUrl('https://cdn.example.com/cover.jpg?token=abc')).toBe(true);
    expect(isArtworkUrl('file:///var/mobile/cover.png')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isArtworkUrl(undefined)).toBe(false);
    expect(isArtworkUrl('')).toBe(false);
    // eslint-disable-next-line unicorn/prefer-https -- the plain-http case is the input under test
    expect(isArtworkUrl('http://cdn.example.com/cover.jpg')).toBe(false);
    expect(isArtworkUrl('storage://example-content/covers/a.jpg')).toBe(false);
    expect(isArtworkUrl('covers/a.jpg')).toBe(false);
  });
});

describe('resolveArtworkUrl', () => {
  const signOne = jest.fn<Promise<string>, [string]>();
  beforeEach(() => signOne.mockReset());

  it('has no artwork when the session has no cover', async () => {
    await expect(resolveArtworkUrl(undefined, signOne)).resolves.toBeUndefined();
    expect(signOne).not.toHaveBeenCalled();
  });

  it('signs a catalog cover named as storage://', async () => {
    signOne.mockResolvedValue('https://signed.example.com/a.jpg?token=t');
    await expect(resolveArtworkUrl('storage://example-content/covers/a.jpg', signOne)).resolves.toBe(
      'https://signed.example.com/a.jpg?token=t',
    );
    expect(signOne).toHaveBeenCalledWith('storage://example-content/covers/a.jpg');
  });

  it('passes an https or file URL through unsigned', async () => {
    await expect(resolveArtworkUrl('https://cdn.example.com/a.jpg', signOne)).resolves.toBe(
      'https://cdn.example.com/a.jpg',
    );
    expect(signOne).not.toHaveBeenCalled();
  });

  it('falls back to the app icon (no artwork) when signing fails', async () => {
    signOne.mockRejectedValue(new Error('offline'));
    await expect(resolveArtworkUrl('storage://example-content/covers/a.jpg', signOne)).resolves.toBeUndefined();
  });

  it('drops a signed URL the engines cannot load, and a ref it cannot sign', async () => {
    // eslint-disable-next-line unicorn/prefer-https -- the plain-http case is the input under test
    signOne.mockResolvedValue('http://insecure.example.com/a.jpg');
    await expect(resolveArtworkUrl('storage://example-content/covers/a.jpg', signOne)).resolves.toBeUndefined();
    await expect(resolveArtworkUrl('covers/a.jpg', signOne)).resolves.toBeUndefined();
  });
});

describe('sessionArtworkUrl', () => {
  const signOne = jest.fn<Promise<string>, [string]>();
  beforeEach(() => signOne.mockReset());

  it("uses the lesson's own cover when the app has no cover lookup", async () => {
    signOne.mockResolvedValue('https://signed.example.com/own.jpg');
    await expect(
      sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', signOne }),
    ).resolves.toBe('https://signed.example.com/own.jpg');
  });

  it("uses the app's cover lookup (a session cover wins over the lesson's own)", async () => {
    signOne.mockImplementation(async (ref) => `https://signed.example.com/${ref.slice('storage://b/'.length)}`);
    const findCover = jest.fn(async () => 'storage://b/session.jpg');
    await expect(
      sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', findCover, signOne }),
    ).resolves.toBe('https://signed.example.com/session.jpg');
    expect(findCover).toHaveBeenCalledWith('m1', 'storage://b/own.jpg');
  });

  it("falls back to the lesson's own cover when the lookup fails", async () => {
    signOne.mockResolvedValue('https://signed.example.com/own.jpg');
    const findCover = jest.fn(async () => {
      throw new Error('offline');
    });
    await expect(
      sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', findCover, signOne }),
    ).resolves.toBe('https://signed.example.com/own.jpg');
  });

  it('gives up after the timeout so a slow cover never holds back playback', async () => {
    jest.useFakeTimers();
    try {
      const pending = sessionArtworkUrl({
        lessonId: 'm1',
        findCover: () => new Promise<string | undefined>(() => undefined),
        signOne,
        timeoutMs: 1000,
      });
      jest.advanceTimersByTime(1000);
      await expect(pending).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});
