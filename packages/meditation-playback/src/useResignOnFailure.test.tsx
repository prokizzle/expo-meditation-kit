// SAT-126 PR 2: a failed session of private catalog audio re-signs once and prepares again, and
// the screen keeps "loading" until the new session reports its own state.
import React from 'react';
import { Text } from 'react-native';
import { act, type ReactTestRenderer } from 'react-test-renderer';

import { render } from '../testing/render.testutil';
import type { Chunk } from '../firebase';
import { useResignOnFailure } from './useResignOnFailure';

let mockState: { playbackState: string; nowPlaying: { lessonId: string } | null } = {
  playbackState: 'ready',
  nowPlaying: { lessonId: 'lesson-1' },
};
const mockForget = jest.fn();
jest.mock('../supabase/catalogAudioClient', () => ({ catalogAudio: { forget: (v: unknown) => mockForget(v) } }));
jest.mock('./log', () => ({ playbackLog: jest.fn() }));
jest.mock('./store', () => ({ usePlaybackStore: (selector: (s: typeof mockState) => unknown) => selector(mockState) }));


const chunk = (audioUrl: string): Chunk => ({ id: 'c', meditationId: 'lesson-1', order: 0, function: 'body', text: '', audioUrl, duration: 10 });
const SIGNED = [chunk('storage://example-content/example/a.mp3')];

const out = (r: ReactTestRenderer) => r.root.findAllByProps({ testID: 'out' })[0].props.children;
const update = (r: ReactTestRenderer, el: React.ReactElement) => act(async () => { r.update(el); });

type Prepare = (c: readonly Chunk[]) => Promise<string>;
type Apply = (result: string) => void;

function Probe({ lessonId, chunks, prepare, apply }: { lessonId: string; chunks: readonly Chunk[] | null; prepare: Prepare; apply: Apply }) {
  return <Text testID="out">{String(useResignOnFailure(lessonId, chunks, prepare, apply))}</Text>;
}

/** A prepare whose result the test releases, one call at a time. */
function deferredPrepare() {
  const releases: Array<(value: string) => void> = [];
  const prepare = jest.fn<Promise<string>, [readonly Chunk[]]>(
    () => new Promise<string>(resolve => { releases.push(resolve); }),
  );
  return { prepare, release: (index: number, value: string) => releases[index](value) };
}

beforeEach(() => {
  mockForget.mockClear();
  mockState = { playbackState: 'ready', nowPlaying: { lessonId: 'lesson-1' } };
});

it('re-signs once on failure and keeps loading until the new session takes over', async () => {
  const { prepare, release } = deferredPrepare();
  const apply = jest.fn();
  const probe = (lessonId = 'lesson-1') => <Probe lessonId={lessonId} chunks={SIGNED} prepare={prepare} apply={apply} />;
  const screen = await render(probe());
  expect(out(screen)).toBe('false');

  mockState = { ...mockState, playbackState: 'failed' };
  await update(screen, probe());
  expect(mockForget).toHaveBeenCalledWith(['storage://example-content/example/a.mp3']);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(out(screen)).toBe('true');

  await act(async () => { release(0, 'specs-1'); });
  expect(apply).toHaveBeenCalledWith('specs-1');

  // The new session reports 'loading', then fails a second time: now the error shows, and there
  // is no second retry.
  mockState = { ...mockState, playbackState: 'loading' };
  await update(screen, probe());
  mockState = { ...mockState, playbackState: 'failed' };
  await update(screen, probe());
  expect(out(screen)).toBe('false');
  expect(prepare).toHaveBeenCalledTimes(1);
});

it('never shows the old failure between the prepared audio and the new session reporting', async () => {
  const { prepare, release } = deferredPrepare();
  const apply = jest.fn();
  const probe = () => <Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />;
  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-1' } };
  const screen = await render(probe());
  expect(out(screen)).toBe('true');

  // The audio is prepared and handed over, but loadSession has not reported yet: the store
  // still says 'failed' from the old session.
  await act(async () => { release(0, 'specs-1'); });
  await update(screen, probe());
  expect(apply).toHaveBeenCalledWith('specs-1');
  expect(out(screen)).toBe('true');

  mockState = { ...mockState, playbackState: 'loading' };
  await update(screen, probe());
  expect(out(screen)).toBe('false');
});

it('drops a re-sign that resolves after the reader has moved to another lesson', async () => {
  const { prepare, release } = deferredPrepare();
  const apply = jest.fn();
  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-1' } };
  const screen = await render(<Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />);
  expect(prepare).toHaveBeenCalledTimes(1);

  // Navigate to lesson 2, which loads its own audio, then lesson 1's re-sign resolves.
  mockState = { playbackState: 'loading', nowPlaying: { lessonId: 'lesson-2' } };
  await update(screen, <Probe lessonId="lesson-2" chunks={SIGNED} prepare={prepare} apply={apply} />);
  await act(async () => { release(0, 'specs-for-lesson-1'); });
  expect(apply).not.toHaveBeenCalled();
  expect(out(screen)).toBe('false');
});

it('retries again when the reader comes back to a lesson it already retried', async () => {
  const prepare = jest.fn(async () => 'specs');
  const apply = jest.fn();
  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-1' } };
  const screen = await render(<Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />);
  await act(async () => undefined);
  expect(prepare).toHaveBeenCalledTimes(1);

  mockState = { playbackState: 'ready', nowPlaying: { lessonId: 'lesson-2' } };
  await update(screen, <Probe lessonId="lesson-2" chunks={SIGNED} prepare={prepare} apply={apply} />);

  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-1' } };
  await update(screen, <Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />);
  await act(async () => undefined);
  expect(prepare).toHaveBeenCalledTimes(2);
});

it('leaves a failure alone when the audio is not signed per session, or another lesson is loaded', async () => {
  const prepare = jest.fn(async () => 'specs');
  const apply = jest.fn();
  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-1' } };
  await render(<Probe lessonId="lesson-1" chunks={[chunk('https://x.test/a.mp3')]} prepare={prepare} apply={apply} />);
  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-2' } };
  await render(<Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />);
  await render(<Probe lessonId="lesson-1" chunks={null} prepare={prepare} apply={apply} />);
  expect(prepare).not.toHaveBeenCalled();
});

it('logs a prepare that fails and lets the error show at once', async () => {
  const prepare = jest.fn(async (): Promise<string> => { throw new Error('offline'); });
  const apply = jest.fn();
  mockState = { playbackState: 'failed', nowPlaying: { lessonId: 'lesson-1' } };
  const screen = await render(<Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />);
  await act(async () => undefined);
  await update(screen, <Probe lessonId="lesson-1" chunks={SIGNED} prepare={prepare} apply={apply} />);
  expect(out(screen)).toBe('false');
  expect(apply).not.toHaveBeenCalled();
  const { playbackLog } = jest.requireMock<{ playbackLog: jest.Mock }>('./log');
  expect(playbackLog).toHaveBeenCalledWith('error', 'resign: failed', { error: 'offline' });
});
