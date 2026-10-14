// BecomingOne's mini player hides once a session finished, failed beyond recovery or was ended,
// like Example', and its button opens the player when the engine holds nothing it can play.
import React from 'react';
import { act } from 'react-test-renderer';
import { MiniPlayerHost } from './MiniPlayerHost';
import { render } from '../testing/render.testutil';
import { playbackManager } from './manager';

const mockPush = jest.fn();
let mockStore: Record<string, unknown>;

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) }));
jest.mock('../firebase', () => ({
  usePlayedLessonIdsCtx: () => ({ status: 'ready', data: new Set<string>() }),
}));
jest.mock('../theme/primitives', () => ({
  MiniPlayer: (props: { onTogglePlay: () => void; title: string }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return (
      <Pressable accessibilityLabel="mini-toggle" onPress={props.onTogglePlay}>
        <Text>{props.title}</Text>
      </Pressable>
    );
  },
}));
jest.mock('./store', () => ({
  usePlaybackStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockStore),
}));
jest.mock('./manager', () => ({
  playbackManager: { currentLesson: null as string | null, toggle: jest.fn(async () => undefined) },
}));

const SESSION = { lessonId: 'lesson-a', title: 'Lesson A', meta: '', coverKind: 'grounding', totalSeconds: 60, clientSessionId: 'c' };

function store(playbackState: string, savedProgress?: number) {
  mockStore = {
    hasHydrated: true,
    nowPlaying: SESSION,
    isPlaying: playbackState === 'playing',
    playbackState,
    lastProgressByLesson: savedProgress === undefined ? {} : { 'lesson-a': savedProgress },
  };
}

const manager = playbackManager as unknown as { currentLesson: string | null; toggle: jest.Mock };

beforeEach(() => {
  mockPush.mockClear();
  manager.toggle.mockClear();
  manager.currentLesson = null;
});

async function pressToggle() {
  const screen = await render(<MiniPlayerHost />);
  const [button] = screen.root.findAll((n) => n.props.accessibilityLabel === 'mini-toggle' && typeof n.props.onPress === 'function');
  await act(async () => {
    (button.props.onPress as () => void)();
  });
}

describe('MiniPlayerHost', () => {
  it.each([
    ['finished', undefined],
    ['failed', 0.4],
    ['idle', undefined],
  ])('hides when the session is %s', async (state, saved) => {
    store(state, saved);
    const screen = await render(<MiniPlayerHost />);
    expect(screen.toJSON()).toBeNull();
  });

  it('shows a session that can resume after a relaunch', async () => {
    store('idle', 0.3);
    const screen = await render(<MiniPlayerHost />);
    expect(screen.toJSON()).not.toBeNull();
  });

  it('toggles the session the engine holds', async () => {
    manager.currentLesson = 'lesson-a';
    store('playing');
    await pressToggle();
    expect(manager.toggle).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('opens the player when the engine holds nothing for it', async () => {
    store('idle', 0.3);
    await pressToggle();
    expect(mockPush).toHaveBeenCalledWith('/player/lesson-a');
    expect(manager.toggle).not.toHaveBeenCalled();
  });

  it('does nothing while the session is loading', async () => {
    manager.currentLesson = 'lesson-a';
    store('loading');
    await pressToggle();
    expect(mockPush).not.toHaveBeenCalled();
    expect(manager.toggle).not.toHaveBeenCalled();
  });
});
