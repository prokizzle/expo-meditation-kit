import { nativeFailureMessage, toPlaybackState } from './nativeState';

describe('toPlaybackState', () => {
  it("maps the contract's 'error' and the older 'failed' to the store's failed state", () => {
    expect(toPlaybackState('error')).toBe('failed');
    expect(toPlaybackState('failed')).toBe('failed');
  });

  it('passes the other engine states through', () => {
    for (const s of ['idle', 'loading', 'ready', 'playing', 'paused', 'finished'] as const) {
      expect(toPlaybackState(s)).toBe(s);
    }
  });

  it('ignores a state this bundle does not know: a newer native build may add a benign one', () => {
    expect(toPlaybackState('buffering')).toBeNull();
    expect(toPlaybackState('')).toBeNull();
  });
});

describe('nativeFailureMessage', () => {
  it("is the engine's own message when it sent one", () => {
    expect(nativeFailureMessage('Chunk 2 could not be decoded')).toBe('Chunk 2 could not be decoded');
  });

  it('has a fixed wording when the message is missing or blank', () => {
    expect(nativeFailureMessage(undefined)).toBe('Native playback failed');
    expect(nativeFailureMessage(' '.repeat(3))).toBe('Native playback failed');
  });
});
