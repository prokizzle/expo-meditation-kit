import { playerStatus } from './playerStatus';

const base = {
  detailFailed: false, resolving: false, hasChunks: true, hasLesson: true,
  playbackState: 'ready',
} as const;

describe('playerStatus', () => {
  it('is ready once the lesson and its audio are loaded', () => {
    expect(playerStatus(base)).toBe('ready');
  });
  it('is an error when the lesson failed to load or no chunk resolved', () => {
    expect(playerStatus({ ...base, detailFailed: true })).toBe('error');
    expect(playerStatus({ ...base, hasChunks: false })).toBe('error');
  });
  it('is loading while the lesson or its audio is still on the way', () => {
    expect(playerStatus({ ...base, hasLesson: false })).toBe('loading');
    expect(playerStatus({ ...base, resolving: true, hasChunks: false })).toBe('loading');
    expect(playerStatus({ ...base, playbackState: 'loading' })).toBe('loading');
  });
  it('shows a failed session as an error (the manager reports loading while it re-signs)', () => {
    expect(playerStatus({ ...base, playbackState: 'failed' })).toBe('error');
  });
});
