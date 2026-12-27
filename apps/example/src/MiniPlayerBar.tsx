import { MeditationPlayer } from '@prokizzle/expo-meditation-player';
import { selectIsPlaying, selectNowPlaying, selectRemainingLabel } from '@prokizzle/meditation-playback';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { playbackManager, playbackStore } from './wiring';

/** The docked bar: what is playing, time left, play/pause. Tapping it opens the full player. */
export function MiniPlayerBar() {
  const nowPlaying = playbackStore(selectNowPlaying);
  const isPlaying = playbackStore(selectIsPlaying);
  const remaining = playbackStore(selectRemainingLabel);
  return (
    <Pressable style={styles.bar} onPress={() => MeditationPlayer.open()} accessibilityRole="button">
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {nowPlaying?.title ?? 'Nothing playing'}
        </Text>
        <Text style={styles.meta}>{remaining}</Text>
      </View>
      <Pressable
        style={styles.toggle}
        onPress={() => void playbackManager.toggle()}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
      >
        <Text style={styles.toggleLabel}>{isPlaying ? 'Pause' : 'Play'}</Text>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  text: { flex: 1 },
  title: { fontSize: 15, fontWeight: '600', color: '#1d2a24' },
  meta: { fontSize: 12, color: '#5b6b63', fontVariant: ['tabular-nums'] },
  toggle: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: '#2f5d50' },
  toggleLabel: { color: '#fff', fontWeight: '600' },
});
