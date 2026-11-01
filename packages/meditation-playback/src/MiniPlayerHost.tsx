// Persistent MiniPlayer that rides above the tab bar on every (tabs)
// screen. Reads the playback store + the user's reflections directly so
// the parent layout doesn't have to thread the data through.
//
// Hides whenever any of:
//   - the playback store hasn't hydrated yet (avoids a flash of stale state)
//   - the user's reflections haven't loaded yet (would otherwise flash the
//     pill for a lesson the user already reflected on)
//   - there is no `nowPlaying` snapshot (nothing has ever loaded this session)
//   - the user has already reflected on `nowPlaying.lessonId` (completed →
//     submitting a reflection is the implicit completion signal we use
//     across Home + Library + Course)
//   - the session finished, failed beyond recovery, or was ended (idle with
//     no saved position): see isMiniPlayerVisible, shared with Example

import type React from 'react';
import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MiniPlayer } from '../theme/primitives';
import { usePlaybackStore } from './store';
import { playbackManager } from './manager';
import {
  selectHasHydrated,
  selectIsPlaying,
  selectLastProgressByLesson,
  selectNowPlaying,
  selectPlaybackState,
} from './selectors';
import { isMiniPlayerVisible, miniPlayerToggleAction } from './miniPlayer';
import { usePlayedLessonIdsCtx } from '../firebase';

// Matches the tabBarStyle.height in app/(tabs)/_layout.tsx. Kept in
// sync by visual inspection — if the tab bar height changes there, bump
// this so the MiniPlayer doesn't overlap the tabs.
const TAB_BAR_HEIGHT = 76;
// Visual breathing room between the MiniPlayer pill and the tab bar.
const LIFT = 8;

export function MiniPlayerHost(): React.ReactElement | null {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const nowPlaying = usePlaybackStore(selectNowPlaying);
  const hasHydrated = usePlaybackStore(selectHasHydrated);
  const isPlaying = usePlaybackStore(selectIsPlaying);
  const playbackState = usePlaybackStore(selectPlaybackState);
  const progressByLesson = usePlaybackStore(selectLastProgressByLesson);
  const played = usePlayedLessonIdsCtx();

  // Hoist hook calls above any early return so React's hook order stays stable.
  const lessonId = nowPlaying?.lessonId;
  const onPress = useCallback(() => {
    if (lessonId) router.push(`/player/${lessonId}`);
  }, [lessonId, router]);
  // Toggles only a session the engine holds and can play; opens the player when it holds none for
  // this lesson (a relaunch), and does nothing while it is still loading.
  const onTogglePlay = useCallback(() => {
    if (!lessonId) return;
    const action = miniPlayerToggleAction({
      lessonId,
      loadedLessonId: playbackManager.currentLesson,
      playbackState,
    });
    if (action === 'toggle') void playbackManager.toggle();
    else if (action === 'open') router.push(`/player/${lessonId}`);
  }, [lessonId, playbackState, router]);

  if (!hasHydrated || !nowPlaying) return null;
  const savedProgress = progressByLesson[nowPlaying.lessonId];
  if (!isMiniPlayerVisible({ nowPlaying, playbackState, savedProgress })) return null;
  // Wait for the reflections subscription before deciding whether to
  // show the pill — otherwise the empty-set fallback briefly resurrects
  // a completed lesson on cold start.
  if (played.status !== 'ready') return null;
  if (played.data.has(nowPlaying.lessonId)) return null;

  return (
    <MiniPlayer
      title={nowPlaying.title}
      meta={nowPlaying.meta}
      coverKind={nowPlaying.coverKind}
      isPlaying={isPlaying}
      bottom={insets.bottom + TAB_BAR_HEIGHT + LIFT}
      onPress={onPress}
      onTogglePlay={onTogglePlay}
    />
  );
}
