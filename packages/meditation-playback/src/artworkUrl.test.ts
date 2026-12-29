import { createFindCover } from '@prokizzle/meditation-catalog';
import { isArtworkUrl, resolveArtworkUrl, sessionArtworkUrl } from './artworkUrl';

describe('isArtworkUrl', () => {
  it('accepts https and file URLs, the two the native engines load', () => {
    expect(isArtworkUrl('https://cdn.example.com/cover.jpg?token=abc')).toBe(true);
    expect(isArtworkUrl('file:///var/mobile/cover.png')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isArtworkUrl(undefined)).toBe(false);
    expect(isArtworkUrl('')).toBe(false);
    // The plain-http case is the input under test.
    expect(isArtworkUrl('http://cdn.example.com/cover.jpg')).toBe(false);
    expect(isArtworkUrl('storage://catalog-content/covers/a.jpg')).toBe(false);
    expect(isArtworkUrl('covers/a.jpg')).toBe(false);
  });
});

describe('resolveArtworkUrl', () => {
  const resolve = jest.fn<Promise<string>, [string]>();
  beforeEach(() => resolve.mockReset());

  it('has no artwork when the session has no cover', async () => {
    await expect(resolveArtworkUrl(undefined, resolve)).resolves.toBeUndefined();
    expect(resolve).not.toHaveBeenCalled();
  });

  it('signs a catalog cover named as storage://', async () => {
    resolve.mockResolvedValue('https://signed.example.com/a.jpg?token=t');
    await expect(resolveArtworkUrl('storage://catalog-content/covers/a.jpg', resolve)).resolves.toBe(
      'https://signed.example.com/a.jpg?token=t',
    );
    expect(resolve).toHaveBeenCalledWith('storage://catalog-content/covers/a.jpg');
  });

  it('passes an https or file URL through unsigned', async () => {
    await expect(resolveArtworkUrl('https://cdn.example.com/a.jpg', resolve)).resolves.toBe(
      'https://cdn.example.com/a.jpg',
    );
    expect(resolve).not.toHaveBeenCalled();
  });

  it('falls back to the app icon (no artwork) when signing fails', async () => {
    resolve.mockRejectedValue(new Error('offline'));
    await expect(resolveArtworkUrl('storage://catalog-content/covers/a.jpg', resolve)).resolves.toBeUndefined();
  });

  it('drops a signed URL the engines cannot load, and a ref it cannot sign', async () => {
    // The plain-http case is the input under test.
    resolve.mockResolvedValue('http://insecure.example.com/a.jpg');
    await expect(resolveArtworkUrl('storage://catalog-content/covers/a.jpg', resolve)).resolves.toBeUndefined();
    await expect(resolveArtworkUrl('covers/a.jpg', resolve)).resolves.toBeUndefined();
  });
});

describe('sessionArtworkUrl', () => {
  const resolve = jest.fn<Promise<string>, [string]>();
  beforeEach(() => resolve.mockReset());

  it("uses the lesson's own cover when the app has no cover lookup", async () => {
    resolve.mockResolvedValue('https://signed.example.com/own.jpg');
    await expect(
      sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', resolve }),
    ).resolves.toBe('https://signed.example.com/own.jpg');
  });

  it("uses the app's cover lookup (a session cover wins over the lesson's own)", async () => {
    resolve.mockImplementation(async (ref) => `https://signed.example.com/${ref.slice('storage://b/'.length)}`);
    const findCover = jest.fn(async () => 'storage://b/session.jpg');
    await expect(
      sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', findCover, resolve }),
    ).resolves.toBe('https://signed.example.com/session.jpg');
    expect(findCover).toHaveBeenCalledWith('m1', 'storage://b/own.jpg');
  });

  it("falls back to the lesson's own cover when the lookup fails", async () => {
    resolve.mockResolvedValue('https://signed.example.com/own.jpg');
    const findCover = jest.fn(async () => {
      throw new Error('offline');
    });
    await expect(
      sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', findCover, resolve }),
    ).resolves.toBe('https://signed.example.com/own.jpg');
  });

  it('gives up after the timeout so a slow cover never holds back playback', async () => {
    jest.useFakeTimers();
    try {
      const pending = sessionArtworkUrl({
        lessonId: 'm1',
        findCover: () => new Promise<string | undefined>(() => undefined),
        resolve,
        timeoutMs: 1000,
      });
      jest.advanceTimersByTime(1000);
      await expect(pending).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('sessionArtworkUrl with the catalog findCover', () => {
  it('shows the course session cover over the lesson own cover', async () => {
    const findCover = createFindCover({
      listCourses: async () => [{ id: 'c', title: 'C', meditationIds: ['m1'] }],
      listCourseSessions: async () => [
        { id: 's1', courseId: 'c', order: 1, title: 'S', description: '', meditationId: 'm1', notice: '', coverAsset: 'storage://b/s1.jpg' },
      ],
    });
    const resolve = async (url: string) => `https://cdn.example.com/${url.slice('storage://'.length)}`;
    await expect(sessionArtworkUrl({ lessonId: 'm1', ownAsset: 'storage://b/own.jpg', findCover, resolve })).resolves.toBe(
      'https://cdn.example.com/b/s1.jpg',
    );
  });
});
