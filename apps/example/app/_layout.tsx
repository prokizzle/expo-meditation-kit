import { MeditationPlayer } from '@prokizzle/expo-meditation-player';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { playbackStore } from '../src/wiring';

/** Keeps the native player's progress line in step with the playback store. */
function useNativePlayerProgress(): void {
  useEffect(
    () =>
      playbackStore.subscribe((state, prev) => {
        if (state.progress !== prev.progress) MeditationPlayer.setProgress(state.progress);
      }),
    [],
  );
}

export default function RootLayout() {
  useNativePlayerProgress();
  return <Stack screenOptions={{ title: 'Meditation Kit' }} />;
}
