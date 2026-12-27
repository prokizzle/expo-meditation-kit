import { MeditationPlayer } from '@prokizzle/expo-meditation-player';
import {
  selectElapsedLabel,
  selectIsPlaying,
  selectNowPlaying,
  selectPlaybackState,
  selectRemainingLabel,
} from '@prokizzle/meditation-playback';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { playbackManager, playbackStore } from './wiring';

async function stopSession(): Promise<void> {
  await playbackManager.stop();
  MeditationPlayer.dismiss();
}

/** The expanded player: title, elapsed and remaining time, play/pause, close and stop. */
export function FullPlayer() {
  const nowPlaying = playbackStore(selectNowPlaying);
  const isPlaying = playbackStore(selectIsPlaying);
  const state = playbackStore(selectPlaybackState);
  const elapsed = playbackStore(selectElapsedLabel);
  const remaining = playbackStore(selectRemainingLabel);
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{nowPlaying?.title ?? 'Nothing playing'}</Text>
      <Text style={styles.meta}>{nowPlaying?.meta}</Text>
      <Text style={styles.clock}>
        {elapsed} / {remaining}
      </Text>
      <Text style={styles.meta}>{state}</Text>
      <Pressable style={styles.primary} onPress={() => void playbackManager.toggle()} accessibilityRole="button">
        <Text style={styles.primaryLabel}>{isPlaying ? 'Pause' : 'Play'}</Text>
      </Pressable>
      <View style={styles.row}>
        <Pressable onPress={() => MeditationPlayer.close()} accessibilityRole="button">
          <Text style={styles.link}>Close</Text>
        </Pressable>
        <Pressable onPress={() => void stopSession()} accessibilityRole="button">
          <Text style={styles.link}>Stop</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#f4f1ea' },
  title: { fontSize: 24, fontWeight: '700', color: '#1d2a24', textAlign: 'center', paddingHorizontal: 24 },
  meta: { fontSize: 14, color: '#5b6b63' },
  clock: { fontSize: 32, fontVariant: ['tabular-nums'], color: '#1d2a24' },
  primary: { marginTop: 12, paddingHorizontal: 32, paddingVertical: 14, borderRadius: 28, backgroundColor: '#2f5d50' },
  primaryLabel: { color: '#fff', fontSize: 18, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 32, marginTop: 8 },
  link: { fontSize: 16, color: '#2f5d50', fontWeight: '600' },
});
