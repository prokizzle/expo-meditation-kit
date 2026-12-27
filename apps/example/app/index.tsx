import type { Meditation } from '@prokizzle/meditation-catalog';
import { formatClock } from '@prokizzle/meditation-playback';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { playMeditation } from '../src/playSession';
import { content } from '../src/wiring';

type Load = { status: 'loading' } | { status: 'ready'; meditations: Meditation[] } | { status: 'failed'; message: string };

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The bundled catalog's meditations; tapping one plays it and docks the mini player. */
export default function Library() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [playError, setPlayError] = useState<string | null>(null);

  useEffect(() => {
    content
      .listMeditations()
      .then((meditations) => setLoad({ status: 'ready', meditations }))
      .catch((err: unknown) => setLoad({ status: 'failed', message: messageOf(err) }));
  }, []);

  const play = (meditation: Meditation) => {
    setPlayError(null);
    playMeditation(meditation).catch((err: unknown) => setPlayError(messageOf(err)));
  };

  if (load.status === 'loading') return <Text style={styles.status}>Loading catalog…</Text>;
  if (load.status === 'failed') return <Text style={styles.status}>Catalog failed: {load.message}</Text>;
  return (
    <View style={styles.screen}>
      {playError ? <Text style={styles.error}>Playback failed: {playError}</Text> : null}
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={load.meditations}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => play(item)} accessibilityRole="button">
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.meta}>
              {item.author ?? 'Unknown'} · {formatClock(item.duration)}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f1ea' },
  status: { padding: 24, fontSize: 16 },
  error: { padding: 16, color: '#9b2c2c' },
  row: { paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#c9c3b6' },
  title: { fontSize: 17, fontWeight: '600', color: '#1d2a24' },
  meta: { marginTop: 4, fontSize: 13, color: '#5b6b63' },
});
