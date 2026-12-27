const mockStop = jest.fn();
const mockClear = jest.fn();
const mockSetState = jest.fn();

import { forgetPlayback } from './forgetPlayback';
import type { PlaybackStore } from './store';

const manager = { stop: () => mockStop() };
const store = {
  getState: () => ({ clear: mockClear }),
  setState: (patch: unknown) => mockSetState(patch),
} as unknown as PlaybackStore;

beforeEach(() => {
  jest.clearAllMocks();
  mockStop.mockResolvedValue(undefined);
});

describe('forgetPlayback', () => {
  it('stops what is playing, clears the store and forgets where every lesson stopped', async () => {
    const report = jest.fn();
    await forgetPlayback(manager, store, report);
    expect(mockStop).toHaveBeenCalledTimes(1);
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockSetState).toHaveBeenCalledWith({ lastProgress: 0, lastProgressByLesson: {} });
    expect(report).not.toHaveBeenCalled();
  });

  it('a failed stop is reported and the store is still cleared', async () => {
    const err = new Error('engine');
    mockStop.mockRejectedValue(err);
    const report = jest.fn();
    await forgetPlayback(manager, store, report);
    expect(report).toHaveBeenCalledWith('stop_playback_after_delete_failed', err);
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockSetState).toHaveBeenCalledWith({ lastProgress: 0, lastProgressByLesson: {} });
  });
});
