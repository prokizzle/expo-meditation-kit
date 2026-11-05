import { sessionChunks } from './sessionChunks';
import { MIN_FLOORED_CHUNKS, chunkedRecordedMs } from './chunkFloor';
import * as Sentry from '@sentry/react-native';
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { ChunkSpec } from '@feelingmindful/meditation-audio';
import {
  Player,
  type PlayerProps,
  type LessonContent,
  type PlayerAmbientController,
  type PlayerPlaybackController,
  type PlayerSessionLengthController,
} from '../screens/Player';
import { useMeditationDetail, getDownloadURL } from '../firebase';
import type { MeditationDetail } from '../firebase/useMeditationDetail';
import type { Async } from '../firebase/asyncResult';
import type { Chunk, Meditation } from '../firebase';
import { playbackManager } from '../playback/manager';
import { playbackLog } from '../playback/log';
import { redactUrl } from '../playback/redactUrl';
import { GCS_BUCKET_PREFIX, isPlayableWithoutSigning } from '../playback/chunkUrl';
import { usePlaybackStore } from '../playback/store';
import {
  selectAmbientAvailable,
  selectAmbientOn,
  selectIsPlaying,
  selectProgress,
} from '../playback/selectors';
import {
  claimReflectionNavigation,
  releaseReflectionNavigation,
} from '../navigation/reflectionGuard';
import type { CoverKind } from '../theme/tokens';
import { CHUNK_BELL_RESERVE_MS, CHUNK_MIN_GAP_MS, USE_FIREBASE_CATALOG } from '../supabase/config';
import { parseCatalogAudioRef } from '../supabase/catalogAudio';
import { catalogAudio } from '../supabase/catalogAudioClient';
import { sessionMetadataFor } from './sessionMetadata';
import { sessionArtworkUrl } from './artworkUrl';
import { resolveChunkSpecs } from './resolveChunkSpecs';
import { sessionBell, spokenChunkCount, withClosingBell, type ClosingBell } from './closingBell';
import { canResignAudio } from './resignOnFailure';
import { playerStatus } from './playerStatus';
import { parseSessionMinutes, sessionMinutesOnOpen, sessionTargetMs } from './sessionLength';

const THEME_TO_COVER: Record<string, CoverKind> = {
  grounding: 'grounding',
  'self-energy': 'selfEnergy',
  selfEnergy: 'selfEnergy',
  'parts-work': 'partsWork',
  partsWork: 'partsWork',
  protectors: 'protectors',
  integration: 'integration',
  softening: 'softening',
  dusk: 'dusk',
};

const THEME_TO_LABEL: Record<string, string> = {
  grounding: 'Grounding',
  'self-energy': 'Self Energy',
  selfEnergy: 'Self Energy',
  'parts-work': 'Parts Work',
  partsWork: 'Parts Work',
  protectors: 'Protectors',
  integration: 'Integration',
  softening: 'Softening',
  dusk: 'Dusk',
};

const DEFAULT_TARGET_DURATION_MS = 10 * 60 * 1000;

const DEFAULT_AMBIENT_PATH: string | undefined = 'ambient/rain-loop.mp3';
const DEFAULT_AMBIENT_LABEL = 'Rain';

function coverKindFor(theme: string | undefined): CoverKind {
  if (!theme) return 'grounding';
  return THEME_TO_COVER[theme] ?? 'grounding';
}

function themeLabelFor(theme: string | undefined): string {
  if (!theme) return 'Meditation';
  return THEME_TO_LABEL[theme] ?? theme.replaceAll(/[-_]/g, ' ');
}

function mapToLesson(
  meditation: Meditation,
  targetDurationMs: number,
  appName: string,
  kind: 'talk' | undefined,
): LessonContent {
  return {
    id: meditation.id,
    eyebrow: 'Now Playing',
    title: meditation.title,
    author: meditation.author ?? appName,
    // A talk is named a talk wherever its meta shows (the mini player too), never 'Meditation'.
    course: kind === 'talk' ? 'Talk' : themeLabelFor(meditation.theme),
    coverKind: coverKindFor(meditation.theme),
    mantra: meditation.mantra ?? '',
    elapsedSeconds: 0,
    totalSeconds: Math.max(1, Math.round(targetDurationMs / 1000)),
  };
}

// Chunk URL shapes and the GCS 403 rule are documented in src/playback/chunkUrl.ts.
const redact = (url: string): string => redactUrl(url) ?? '[redacted]';

async function resolveChunkUrl(audioUrl: string): Promise<string> {
  // Catalog audio in a private bucket (SAT-126): signed as the reader, for a few hours.
  if (parseCatalogAudioRef(audioUrl)) {
    playbackLog('info', 'resolveChunkUrl: catalog→sign');
    return catalogAudio.signOne(audioUrl);
  }
  // Supabase and static content store absolute, ready-to-play URLs, except raw GCS values copied
  // over from Firestore by the seed; those fall through to the signing branch below.
  if (isPlayableWithoutSigning(audioUrl, !USE_FIREBASE_CATALOG)) {
    return audioUrl;
  }
  // Already a signed download URL — use as-is.
  if (/firebasestorage\.googleapis\.com/i.test(audioUrl)) {
    playbackLog('info', 'resolveChunkUrl: passthrough signed (token redacted)');
    return audioUrl;
  }
  // Raw GCS URL — extract the storage path and sign it.
  if (audioUrl.startsWith(GCS_BUCKET_PREFIX)) {
    const path = audioUrl.slice(GCS_BUCKET_PREFIX.length);
    playbackLog('info', 'resolveChunkUrl: GCS→sign', { path });
    try {
      const signed = await getDownloadURL(path);
      playbackLog('info', 'resolveChunkUrl: GCS→signed OK', { url: redact(signed) });
      return signed;
    } catch (err) {
      playbackLog('error', 'resolveChunkUrl: GCS→sign FAILED', {
        path,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }
  // Bare storage path (or any other non-http value).
  // Ambient assets often hit this path with paths that may not exist yet
  // (e.g. ambient/rain-loop.mp3). The ambient effect catches and hides the toggle.
  playbackLog('info', 'resolveChunkUrl: bare path→sign', { audioUrl: redact(audioUrl) });
  try {
    const signed = await getDownloadURL(audioUrl);
    playbackLog('info', 'resolveChunkUrl: bare→signed OK', { url: redact(signed) });
    return signed;
  } catch (err) {
    playbackLog('info', 'resolveChunkUrl: bare→sign FAILED (ok if ambient)', {
      audioUrl: redact(audioUrl),
      error: String(err),
    });
    throw err;
  }
}

async function toChunkSpecs(chunks: readonly Chunk[]): Promise<ChunkSpec[]> {
  playbackLog('info', 'toChunkSpecs: input', { total: chunks.length });
  // One signing call for every private catalog object; each chunk below then reads it from the
  // signer's cache. A failure here is not fatal: each chunk signs alone, and once more on failure.
  await catalogAudio.signAll(chunks.map(c => c.audioUrl).filter(Boolean)).catch((err: unknown) => {
    playbackLog('error', 'toChunkSpecs: batch sign failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  });
  // A chunk that still fails fails the whole load (visible error state), never silence.
  return resolveChunkSpecs(chunks, {
    resolve: async (audioUrl) => resolveChunkUrl(audioUrl),
    forget: (audioUrls) => catalogAudio.forget(audioUrls),
    report: (err, c) => {
      playbackLog('error', 'toChunkSpecs: chunk failed after a retry', {
        chunkId: c.id,
        error: err instanceof Error ? err.message : String(err),
      });
      Sentry.captureException(err, {
        tags: { area: 'playback', stage: 'resolve-chunk-url' },
        // Firestore can hold an already-signed URL; never send its token to Sentry.
        extra: { chunkId: c.id, audioUrl: redact(c.audioUrl), meditationId: c.meditationId },
      });
    },
    // A chunk doc with no audio becomes silence in the composed session; make that visible.
    reportMissing: (missing) => {
      const chunkIds = missing.map((c) => c.id);
      playbackLog('error', 'toChunkSpecs: chunks with no audio skipped', { chunkIds });
      Sentry.captureException(new Error(`${missing.length} chunk(s) have no audio`), {
        tags: { area: 'playback', stage: 'chunk-missing-audio' },
        extra: { chunkIds, meditationId: missing[0]?.meditationId },
      });
    },
  });
}

/** Re-signs a session's audio after a failure: forget the cached URLs, then resolve again. */
function resignerFor(chunks: readonly Chunk[]): (() => Promise<ChunkSpec[]>) | undefined {
  const audio = chunks.map(c => c.audioUrl);
  if (!canResignAudio(audio)) return undefined;
  return () => {
    catalogAudio.forget(audio);
    return toChunkSpecs(chunks);
  };
}

/** A re-signer whose session still ends with its bell (SAT-146). */
function withBell(
  resign: (() => Promise<ChunkSpec[]>) | undefined,
  bell: ClosingBell | null,
): (() => Promise<ChunkSpec[]>) | undefined {
  return resign && (async () => withClosingBell(await resign(), bell));
}

/** The snapshot's chosen length (SAT-144): only a chosen one, so as recorded leaves it unset. */
function sessionMinutesField(minutes: number | null): { sessionMinutes?: number } {
  return minutes === null ? {} : { sessionMinutes: minutes };
}

/**
 * The player view's length control (SAT-144), for a meditation of two or more chunks when the app
 * asks for it. `request` records the listener's choice; the route then re-prepares the session.
 */
function lengthControl(args: {
  adjustable: boolean;
  kind: 'talk' | undefined;
  chunkCount: number;
  recordedMs: number;
  minutes: number | null;
  request: (minutes: number | null) => void;
}): PlayerSessionLengthController | undefined {
  if (!args.adjustable || args.kind === 'talk' || args.chunkCount < MIN_FLOORED_CHUNKS) return undefined;
  return {
    recordedSeconds: Math.round(args.recordedMs / 1000),
    minutes: args.minutes,
    onChange: (next) => {
      if (next !== args.minutes) args.request(next);
    },
  };
}

export default function PlayerRoute({
  PlayerView = Player,
  appName = 'BecomingOne',
  defaultAmbientPath = DEFAULT_AMBIENT_PATH,
  useDetail = useMeditationDetail,
  kind,
  findCover,
  autoplay = true,
  adjustableLength = false,
  findClosingBell,
}: {
  PlayerView?: ComponentType<PlayerProps>;
  appName?: string;
  defaultAmbientPath?: string | null;
  /** Loads what this route plays. Fixed per route: it is called as a hook. */
  useDetail?: (id: string | null | undefined) => Async<MeditationDetail>;
  /**
   * 'talk' (SAT-130, Example): the recording plays at its own length, never padded to a chosen session
   * length, and the session is marked a talk, so finishing it opens no reflection.
   */
  kind?: 'talk';
  /**
   * The cover the app shows for this lesson (Example: a session's cover wins over the lesson's
   * own), as a catalog ref or URL. Signed and handed to the native engine as lock-screen artwork.
   * Without it the lesson's own cover is used; without either, the engine shows the app icon.
   */
  findCover?: (lessonId: string, ownAsset: string | undefined) => Promise<string | undefined>;
  /**
   * Start the session as soon as it is prepared (default). Reopening the player for the session
   * already loaded keeps its play/pause state: the manager plays only after a fresh prepare.
   */
  autoplay?: boolean;
  /**
   * Offer the player view a length control for a meditation of two or more chunks (SAT-144,
   * Example). A change re-prepares the loaded session at the new length (retargetSession).
   */
  adjustableLength?: boolean;
  /**
   * The closing bell to ring after the last spoken chunk (SAT-146, Example), read as each session
   * loads; null for none. Never asked for a talk. Without it (BecomingOne) no bell rings.
   */
  findClosingBell?: () => Promise<ClosingBell | null>;
}) {
  const { id, minutes } = useLocalSearchParams<{ id: string; minutes?: string }>();
  const router = useRouter();
  const detail = useDetail(id);
  // Set by the length control, so only the listener's change re-prepares the loaded session.
  const retargetPending = useRef(false);
  // Reopening the session in progress keeps its length, even when the page that opened it pushed
  // an older choice; once the listener picks a length here, the route carries it.
  const openedMinutes = useMemo(() => sessionMinutesOnOpen(usePlaybackStore.getState(), id), [id]);
  const listenerChose = useRef<string | null>(null);
  const chosenMinutes =
    kind === 'talk'
      ? null
      : openedMinutes === undefined || listenerChose.current === id
        ? parseSessionMinutes(minutes)
        : openedMinutes;

  const [resolving, setResolving] = useState(true);
  const [chunkSpecs, setChunkSpecs] = useState<readonly ChunkSpec[]>([]);
  // The bell the loaded chunks end with (SAT-146): its length counts toward the session's.
  const [closingBell, setClosingBell] = useState<ClosingBell | null>(null);
  const [artworkUrl, setArtworkUrl] = useState<string | undefined>(undefined);

  // Use the global navigation guard (also called by the root layout's
  // finished-listener) as the single source of truth — when the user
  // dismisses the reflection sheet, the pathname effect in _layout.tsx
  // releases the flag, re-enabling the manual tap. No local ref
  // needed, no stale-flag-on-return edge case.
  const openReflection = () => {
    if (!claimReflectionNavigation()) return;
    try {
      router.push(`/reflection/${id}`);
    } catch (err) {
      // router.push doesn't normally throw, but if it does the global
      // guard would otherwise stay claimed permanently and block every
      // subsequent reflection open.
      releaseReflectionNavigation();
      throw err;
    }
  };

  useEffect(() => {
    playbackLog('info', 'detail effect', { id, status: detail.status });
    // Drop stale specs whenever the lesson id changes.
    setChunkSpecs([]);
    setClosingBell(null);
    setArtworkUrl(undefined);
    setResolving(detail.status !== 'error');
    if (detail.status !== 'ready') {
      playbackLog('info', 'detail: not ready, returning');
      return;
    }
    // useMeditationDetail keeps the prior meditation in `detail.data`
    // until the next fetch resolves. Skip running toChunkSpecs on the
    // outgoing meditation — it would just be wasted async work that we
    // immediately discard once the fresh data lands.
    if (detail.data.meditation.id !== id) {
      playbackLog('info', 'detail: id mismatch', {
        routeId: id,
        detailId: detail.data.meditation.id,
      });
      return;
    }
    playbackLog('info', 'detail: ready', {
      chunks: detail.data.chunks.length,
      meditationId: detail.data.meditation.id,
    });
    let cancelled = false;
    (async () => {
      try {
        const meditation = detail.data.meditation;
        // The cover resolves beside the chunks, so the session loads once with its artwork; it
        // never fails and settles within ARTWORK_TIMEOUT_MS.
        const [specs, artwork, bell] = await Promise.all([
          toChunkSpecs(sessionChunks(meditation, detail.data.chunks)),
          sessionArtworkUrl({
            lessonId: meditation.id,
            ownAsset: meditation.coverAsset,
            findCover,
            signOne: (ref) => catalogAudio.signOne(ref),
          }),
          // A reopen keeps the bell the session loaded with, whatever the setting says now.
          sessionBell(kind, findClosingBell, playbackManager.loadedChunks(meditation.id)),
        ]);
        playbackLog('info', 'toChunkSpecs: done', { specs: specs.length, artwork: !!artwork });
        if (!cancelled) {
          setArtworkUrl(artwork);
          setClosingBell(specs.length > 0 ? bell : null);
          setChunkSpecs(withClosingBell(specs, bell));
          setResolving(false);
        }
      } catch (err) {
        playbackLog('error', 'toChunkSpecs: threw', {
          error: err instanceof Error ? err.message : String(err),
        });
        if (!cancelled) { setChunkSpecs([]); setResolving(false); }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, detail, findCover, kind, findClosingBell]);

  // Compose to the meditation's own audio length (raw seconds) so the scrubber
  // total and session length match the actual content instead of a flat
  // 10-minute default. Falls back to summing chunk durations, then to the
  // default when no data. A chosen session length pads past it (targetDurationMs below).
  const recordedMs = useMemo(() => {
    if (detail.status !== 'ready' || detail.data.meditation.id !== id) {
      return DEFAULT_TARGET_DURATION_MS;
    }
    const rawSeconds =
      detail.data.meditation.duration > 0
        ? detail.data.meditation.duration
        : detail.data.chunks.reduce((sum, c) => sum + (c.duration || 0), 0);
    if (rawSeconds <= 0) return DEFAULT_TARGET_DURATION_MS;
    // A chunk-built Example meditation of two or more chunks is already floored at 10:00 (SAT-143,
    // content.ts); the chunks also keep at least CHUNK_MIN_GAP_MS between them (SAT-142). From two
    // spoken chunks the length keeps the closing bell's room whether it rings or not (SAT-146,
    // Nick 2026-11-01, review of #1225), the length the row shows; with the bell off the room is
    // silence between the parts. A lone chunk plays no longer than its speech: Android pads only
    // between chunks, so there the bell, when it rings, counts as the second chunk.
    const recorded = Math.round(rawSeconds * 1000);
    const spoken = sessionChunks(detail.data.meditation, detail.data.chunks).map((c) => c.duration);
    return spoken.length >= MIN_FLOORED_CHUNKS
      ? chunkedRecordedMs(recorded, spoken, CHUNK_MIN_GAP_MS, CHUNK_BELL_RESERVE_MS)
      : chunkedRecordedMs(
        recorded,
        closingBell ? [...spoken, closingBell.durationMs / 1000] : spoken,
        CHUNK_MIN_GAP_MS,
      );
  }, [id, detail, closingBell]);
  // A chosen session length (SAT-124, Example) pads silence evenly, never below the recording.
  const targetDurationMs = sessionTargetMs(recordedMs, chosenMinutes);

  // Per-meditation ambient soundscape, falling back to the app default when the
  // meditation doc doesn't specify one.
  const ambientPath: string | undefined =
    detail.status === 'ready' && detail.data.meditation.id === id
      ? (detail.data.meditation.ambientUrl ?? defaultAmbientPath ?? undefined)
      : defaultAmbientPath ?? undefined;
  const ambientLabel =
    (detail.status === 'ready' && detail.data.meditation.id === id
      ? detail.data.meditation.ambientLabel
      : undefined) ?? (defaultAmbientPath ? DEFAULT_AMBIENT_LABEL : 'Soundscape');

  const [ambientResolvedUrl, setAmbientResolvedUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // Clear any prior lesson's resolved ambient while the new path resolves, so
    // the publish effect can't re-push a stale URL on navigation.
    setAmbientResolvedUrl(undefined);
    if (!ambientPath) {
      setAmbientResolvedUrl(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const url = await resolveChunkUrl(ambientPath);
        if (!cancelled) setAmbientResolvedUrl(url);
      } catch {
        if (!cancelled) setAmbientResolvedUrl(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, ambientPath]);

  // Push the ambient URL into the manager whenever it resolves; the manager
  // hides it from the UI until the URL is set. Keyed only on the resolved URL —
  // the resolve effect above re-runs per lesson (clearing to undefined first),
  // so this fires on every real change without republishing a stale URL on a
  // bare `id` change.
  useEffect(() => {
    if (ambientResolvedUrl !== undefined) {
      playbackManager.setAmbientUrl(ambientResolvedUrl);
    }
  }, [ambientResolvedUrl]);

  const lesson = useMemo<LessonContent | undefined>(() => {
    if (detail.status !== 'ready') return undefined;
    if (detail.data.meditation.id !== id) return undefined;
    return mapToLesson(detail.data.meditation, targetDurationMs, appName, kind);
  }, [id, detail, targetDurationMs, appName, kind]);

  // A talk sets writeHealthKit: false, so it is never logged as mindful minutes (SAT-130).
  const sessionMetadata = useMemo(
    () =>
      sessionMetadataFor({
        title: detail.status === 'ready' ? detail.data.meditation.title : appName,
        artist:
          detail.status === 'ready'
            ? (detail.data.meditation.author ?? appName)
            : appName,
        kind,
        artworkUrl,
      }),
    [detail, appName, kind, artworkUrl],
  );

  // HealthKit is never requested here: the system sheet would cover the session as it starts and
  // race its prepare. The manager asks once, after the first meditation finishes.

  // Re-signs this lesson's audio after a failure (SAT-126); the manager calls it, so it works with
  // the player closed too. Undefined when the audio is not signed per session.
  const resign = useMemo(
    () =>
      detail.status === 'ready' && detail.data.meditation.id === id
        ? withBell(resignerFor(sessionChunks(detail.data.meditation, detail.data.chunks)), closingBell)
        : undefined,
    [id, detail, closingBell],
  );

  // Bind the route to whatever lesson it's pointing at. The manager
  // no-ops if the SDK already has this lessonId loaded — relaunches +
  // re-opens via MiniPlayer reuse the same engine state.
  useEffect(() => {
    playbackLog('info', 'loadSession gate', { hasId: !!id, hasLesson: !!lesson, specs: chunkSpecs.length });
    if (!id || !lesson || chunkSpecs.length === 0) return;
    void playbackManager.loadSession({
      lessonId: lesson.id,
      snapshot: {
        lessonId: lesson.id,
        title: lesson.title,
        meta: `${lesson.author}${lesson.course ? ` · ${lesson.course}` : ''}`,
        coverKind: lesson.coverKind,
        totalSeconds: lesson.totalSeconds,
        ...(kind === 'talk' ? { kind } : {}),
        ...sessionMinutesField(chosenMinutes),
      },
      chunks: chunkSpecs,
      targetDurationMs,
      metadata: sessionMetadata,
      // Plays once prepared; a re-bind of the loaded session (mini player) never restarts it.
      autoplay,
      ...(resign ? { resign } : {}),
    });
    // NB: no cleanup. Audio survives this route unmounting so the user
    // can keep listening while browsing Library / Home.
  }, [id, lesson, chunkSpecs, targetDurationMs, sessionMetadata, kind, autoplay, resign, chosenMinutes]);

  // A length the listener chose mid-session (SAT-144): the loaded session is prepared again at it
  // and resumes at the start of the chunk it was in, still the same session.
  useEffect(() => {
    if (!retargetPending.current || !lesson || chunkSpecs.length === 0) return;
    retargetPending.current = false;
    void playbackManager.retargetSession({
      lessonId: lesson.id,
      targetDurationMs,
      totalSeconds: lesson.totalSeconds,
      ...sessionMinutesField(chosenMinutes),
    });
  }, [lesson, chunkSpecs, targetDurationMs, chosenMinutes]);

  // Mirror live SDK state into the UI by reading the store the manager
  // writes to.
  const playbackState = usePlaybackStore(s => s.playbackState);
  const isPlaying = usePlaybackStore(selectIsPlaying);
  const progress = usePlaybackStore(selectProgress);
  const ambientAvailable = usePlaybackStore(selectAmbientAvailable);
  const ambientOn = usePlaybackStore(selectAmbientOn);

  const playback: PlayerPlaybackController | undefined =
    chunkSpecs.length > 0
      ? {
          isPlaying,
          progress,
          onTogglePlay: () => {
            void playbackManager.toggle();
          },
          onSeek: (fraction: number) => {
            playbackManager.seek(fraction);
          },
        }
      : undefined;

  const sessionLength = lengthControl({
    adjustable: adjustableLength,
    kind,
    chunkCount: spokenChunkCount(chunkSpecs),
    recordedMs,
    minutes: chosenMinutes,
    request: (next) => {
      retargetPending.current = true;
      listenerChose.current = id;
      router.setParams({ minutes: next === null ? '' : String(next) });
    },
  });

  const ambient: PlayerAmbientController | undefined = ambientAvailable
    ? {
        isOn: ambientOn,
        label: ambientLabel,
        onToggle: () => {
          void playbackManager.ambientToggle();
        },
      }
    : undefined;

  return (
    <PlayerView
      status={playerStatus({
        detailFailed: detail.status === 'error',
        resolving,
        hasChunks: chunkSpecs.length > 0,
        hasLesson: !!lesson,
        playbackState,
      })}
      lessonId={id}
      lesson={lesson}
      kind={kind}
      playback={playback}
      ambient={ambient}
      onClose={() => router.back()}
      onMore={kind === 'talk' ? undefined : openReflection}
      sessionLength={sessionLength}
      onEndSession={async () => {
        await playbackManager.stop();
        router.back();
      }}
    />
  );
}
