const mockStop = jest.fn();
const mockClear = jest.fn();
const mockSetState = jest.fn();

jest.mock('./manager', () => ({ playbackManager: { stop: () => mockStop() } }));
jest.mock('./store', () => ({
  usePlaybackStore: { getState: () => ({ clear: mockClear }), setState: (patch: unknown) => mockSetState(patch) },
}));

import { forgetPlayback } from './forgetPlayback';

beforeEach(() => {
  jest.clearAllMocks();
  mockStop.mockResolvedValue(undefined);
});

describe('forgetPlayback', () => {
  it('stops what is playing, clears the store and forgets where every lesson stopped', async () => {
    const report = jest.fn();
    await forgetPlayback(report);
    expect(mockStop).toHaveBeenCalledTimes(1);
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockSetState).toHaveBeenCalledWith({ lastProgress: 0, lastProgressByLesson: {} });
    expect(report).not.toHaveBeenCalled();
  });

  it('a failed stop is reported and the store is still cleared', async () => {
    const err = new Error('engine');
    mockStop.mockRejectedValue(err);
    const report = jest.fn();
    await forgetPlayback(report);
    expect(report).toHaveBeenCalledWith('stop_playback_after_delete_failed', err);
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockSetState).toHaveBeenCalledWith({ lastProgress: 0, lastProgressByLesson: {} });
  });
});
