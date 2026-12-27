import { sessionChunks } from './sessionChunks';
import type { Meditation } from '@prokizzle/meditation-catalog';
test('standalone recordings enter the real audio engine without masking missing chunks', () => {
  const meditation: Meditation = { id: 'breath', title: 'Breath', theme: '', hasChunks: false, duration: 60, audioUrl: 'https://example.com/breath.mp3' };
  expect(sessionChunks(meditation, [])).toEqual([expect.objectContaining({ id: 'breath', duration: 60, function: 'body', audioUrl: meditation.audioUrl })]);
  expect(sessionChunks({ ...meditation, hasChunks: true }, [])).toEqual([]);
  expect(sessionChunks({ ...meditation, audioUrl: undefined }, [])).toEqual([]);
  expect(sessionChunks({ ...meditation, duration: Number.NaN }, [])).toEqual([]);
});
