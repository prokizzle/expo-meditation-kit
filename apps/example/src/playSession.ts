// Loads one catalog item into the playback manager and docks the native player.
import { MeditationPlayer } from '@prokizzle/expo-meditation-player';
import type { Meditation } from '@prokizzle/meditation-catalog';
import { resolveChunkSpecs, sessionChunks, sessionMetadataFor } from '@prokizzle/meditation-playback';
import { PLAYER_BAR_COMPONENT, PLAYER_VIEW_COMPONENT } from './playerViewNames';
import { content, playbackManager } from './wiring';

// The bundled catalog's audio is already a playable file:// URL, so resolving is the identity and
// nothing is cached to forget.
const chunkDeps = {
  resolve: async (audioUrl: string) => audioUrl,
  forget: () => {},
  report: () => {},
  reportMissing: () => {},
};

async function dockPlayer(): Promise<void> {
  await MeditationPlayer.mount({ barComponent: PLAYER_BAR_COMPONENT, playerComponent: PLAYER_VIEW_COMPONENT });
}

export async function playMeditation(meditation: Meditation): Promise<void> {
  const chunks = sessionChunks(meditation, await content.getChunksForMeditation(meditation.id));
  const specs = await resolveChunkSpecs(chunks, chunkDeps);
  await playbackManager.loadSession({
    lessonId: meditation.id,
    snapshot: {
      lessonId: meditation.id,
      title: meditation.title,
      meta: meditation.author ?? '',
      coverKey: null,
      totalSeconds: meditation.duration,
    },
    chunks: specs,
    targetDurationMs: meditation.duration * 1000,
    metadata: sessionMetadataFor({ title: meditation.title, artist: meditation.author ?? 'Meditation Kit' }),
    autoplay: true,
  });
  await dockPlayer();
}
