import { redactUrl } from './redactUrl';

describe('redactUrl', () => {
  it('strips the token query from a signed Firebase download URL', () => {
    expect(
      redactUrl('https://firebasestorage.googleapis.com/v0/b/x/o/chunk.mp3?alt=media&token=secret'),
    ).toBe('https://firebasestorage.googleapis.com/v0/b/x/o/chunk.mp3');
  });

  it('strips a fragment', () => {
    expect(redactUrl('https://example.com/a.mp3#token=secret')).toBe('https://example.com/a.mp3');
  });

  it('leaves a bare storage path unchanged', () => {
    expect(redactUrl('meditations/chunks/a.mp3')).toBe('meditations/chunks/a.mp3');
  });

  it('never returns the query when nothing precedes it', () => {
    expect(redactUrl('?token=secret')).toBe('[redacted]');
  });

  it('passes through a missing value', () => {
    expect(redactUrl(undefined)).toBeUndefined();
    expect(redactUrl(null)).toBeUndefined();
  });
});
