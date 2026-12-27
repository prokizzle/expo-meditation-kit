// PlaybackManager: owns the audio engine's lifecycle. An app makes one with createPlaybackManager
// and keeps it for the life of the process.
//
// Before this file existed, the Player route owned `prepare()` /
// subscriptions via the usePlayback hook, and the route's cleanup tore
// down the SDK on dismiss. Audio died when the user closed the player.
//
// Lifting the SDK out of the React tree means audio survives navigation:
// the Player route just *binds* to whatever the manager is currently
// playing, the Library MiniPlayer can pause without reopening the
// player, and the Home Continue row is a re-bind point, not a re-mount.

import { createHealthPrompt, type HealthPrompt, type MindfulWindow } from '@prokizzle/meditation-health';
import type { PlaybackManagerDeps, PlaybackReporter } from './deps';
import type { AudioEngine, ChunkSpec } from './engine';
import { createPlaybackLog, type PlaybackLog } from './log';
import { nativeFailureMessage, toPlaybackState } from './nativeState';
import { redactUrl } from './redactUrl';
import { chunkStartFraction } from './sessionLength';
import type { FinishedListener, LoadSessionArgs, PlaybackManager, RetargetArgs } from './managerApi';
import type { NowPlayingSnapshot, PlaybackStore } from './store';
import { isLoadedSessionReusable } from './utils/sessionReuse';

export type { FinishedListener, LoadSessionArgs, PlaybackManager, RetargetArgs } from './managerApi';

const DEFAULT_AMBIENT_VOLUME = 0.3;

type MindfulWriter = (window: MindfulWindow) => Promise<unknown>;

/**
 * The engine's JS-callable mindful-session write, when this build has one. No shipped build does
 * yet: native writes the sample itself at a natural finish. On iOS, native also keeps a session
 * that finished before access was decided and writes it on the grant, so the JS backlog is off
 * there (nativeKeepsPendingSession). Elsewhere, until a build adds
 * `writeMindfulSession(startMs, endMs, id)`, the session that prompted the request is kept in
 * storage (HEALTH_PENDING_SESSIONS_KEY) and written by the first build that has it.
 */
function nativeMindfulWriter(engine: AudioEngine): MindfulWriter | undefined {
  const write = engine.writeMindfulSession;
  if (typeof write !== 'function') return undefined;
  return (w) => write.call(engine, w.startMs, w.endMs, w.id);
}

/** The mindful-minutes prompt the manager uses when the app passes none. */
function defaultHealthPrompt(deps: PlaybackManagerDeps): HealthPrompt {
  return createHealthPrompt({
    storage: deps.storage,
    request: () => deps.engine.requestHealthAuthorization(),
    isActive: () => deps.env.isActive(),
    onceActive: (cb) => deps.env.onceActive(cb),
    writeSession: nativeMindfulWriter(deps.engine),
    nativeKeepsPending: deps.env.nativeKeepsPendingSession(),
  });
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Where a fresh prepare starts and whether it plays. */
interface StartPlan {
  resumeAt: number | null;
  play: boolean;
}

// Throttle lastProgress writes — the SDK fires progress at ~10Hz; we only
// need to persist a value the user can resume from.
const LAST_PROGRESS_WRITE_MS = 5000;
const SEEK_PROGRESS_SETTLE_MS = 750;

class SessionManager implements PlaybackManager {
  private readonly engine: AudioEngine;
  private readonly store: PlaybackStore;
  private readonly reporter: PlaybackReporter | undefined;
  private readonly randomId: () => string;
  private readonly clock: (() => number) | undefined;
  private readonly log: PlaybackLog;
  /** The mindful-minutes permission, asked after the first meditation finishes (never on open). */
  private readonly healthPrompt: HealthPrompt;

  private currentLessonId: string | null = null;
  private listenersAttached = false;
  private ambientUrl: string | null = null;
  private ambientOn = false;
  private ambientVolume = DEFAULT_AMBIENT_VOLUME;
  private ambientToggleInFlight = false;
  private ambientGeneration = 0;
  private stopInFlight = false;
  private ambientStopRequested = false;
  private lastProgressWriteAt = 0;
  private isPrepared = false;
  private loadGeneration = 0;
  /** Lesson of the newest loadSession that has not settled yet. Assigned before the awaited
   *  stop of the outgoing session, so it leads `currentLessonId` during a switch. */
  private inFlightLessonId: string | null = null;
  private pendingSeekFraction: number | null = null;
  private pendingSeekUntil = 0;
  private finishedListeners = new Set<FinishedListener>();
  /**
   * The snapshot of the session the engine holds, set together with currentLessonId.
   * The store's nowPlaying is replaced as soon as a new load starts, before the outgoing session
   * stops, so a finish must carry this one instead.
   */
  private currentSession: NowPlayingSnapshot | null = null;
  /** The load the engine holds, kept so a failure can prepare it again with re-signed audio. */
  private currentLoad: LoadSessionArgs | null = null;
  /** True once the current session used its one re-sign; reset by each new loadSession. */
  private resignUsed = false;
  /** True while a re-sign and its prepare run; failures meanwhile belong to the old session. */
  private recovering = false;
  /** Whether the engine was playing, for resuming after a failure. */
  private wasPlaying = false;
  /**
   * When the current session first played (epoch ms), for its mindful-minutes window. Set once per
   * loadSession and kept across a re-sign recovery, so the window covers the whole session.
   */
  private sessionStartedAt: number | null = null;

  constructor(deps: PlaybackManagerDeps) {
    this.engine = deps.engine;
    this.store = deps.store;
    this.reporter = deps.reporter;
    this.randomId = deps.randomId;
    this.clock = deps.now;
    this.log = createPlaybackLog(deps.reporter);
    this.healthPrompt = deps.health ?? defaultHealthPrompt(deps);
  }

  /** Epoch ms from the injected clock, else Date.now (read at each call). */
  private now(): number {
    return this.clock ? this.clock() : Date.now();
  }

  /** Sends an error to the reporter, if any. A failing reporter never breaks playback. */
  private report(err: unknown, ctx: { tags: Record<string, string>; extra?: Record<string, unknown> }): void {
    try {
      this.reporter?.captureException(err, ctx);
    } catch {
      // Reporting is best effort.
    }
  }

  /**
   * A decode or load failure the engine could not recover from after its own retry. Reported
   * here because it arrives as an event, not as a rejected call: without this it never reaches
   * the reporter. The player shows its error state from the store.
   */
  private reportNativeFailure(state: string, message: string | undefined): void {
    this.report(new Error(nativeFailureMessage(message)), {
      tags: { area: 'playback', stage: 'native' },
      extra: { lessonId: this.currentLessonId, nativeState: state },
    });
  }

  /**
   * A native failure event. Ignored when the engine holds no session (a late event from a stopped
   * or failed one) and while a prepare is in flight, whose own outcome decides what shows (the
   * prepare's catch reports it, so it is not reported twice). Otherwise it is reported, then
   * re-signed once when the load allows it, or the session fails: that also stops the soundscape,
   * which would otherwise keep playing with no mini player to stop it.
   */
  private handleNativeFailure(state: string, message: string | undefined): void {
    if (!this.currentLoad) return;
    if (this.recovering || !this.isPrepared) return;
    this.reportNativeFailure(state, message);
    if (this.canResign()) {
      void this.recover();
      return;
    }
    void this.failSession();
  }

  private attachListeners(): void {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    this.engine.addStateListener(({ state, message }) => {
      const next = toPlaybackState(state);
      if (next === null) {
        // A state this bundle does not know (a newer native build): leave the session alone.
        this.log('info', `state → ${state} (unknown, ignored)`, { lessonId: this.currentLessonId });
        return;
      }
      this.log(next === 'failed' ? 'error' : 'info', `state → ${state}`, {
        lessonId: this.currentLessonId,
        ...(message ? { message } : {}),
      });
      if (next === 'failed') {
        this.handleNativeFailure(state, message);
        return;
      }
      if (next === 'playing' && this.sessionStartedAt === null && this.currentLoad) {
        this.sessionStartedAt = this.now();
      }
      if (next === 'playing' || next === 'paused') this.wasPlaying = next === 'playing';
      this.store.setState({
        playbackState: next,
        isPlaying: next === 'playing',
      });
    });
    this.engine.addProgressListener(({ fraction }) => {
      const clamped = clamp01(fraction);
      const now = this.now();
      if (this.pendingSeekFraction != null) {
        const seekSettled = Math.abs(clamped - this.pendingSeekFraction) < 0.01;
        const seekExpired = now >= this.pendingSeekUntil;
        if (!seekSettled && !seekExpired) return;
        this.pendingSeekFraction = null;
        this.pendingSeekUntil = 0;
      }
      this.store.setState({ progress: clamped });
      // Throttled persist write so the Continue row can resume after
      // a relaunch. Persist middleware flushes only the partialize
      // slots, so this hits storage once per write — not once
      // per progress tick.
      if (now - this.lastProgressWriteAt > LAST_PROGRESS_WRITE_MS) {
        this.lastProgressWriteAt = now;
        const lessonId = this.currentLessonId;
        this.store.setState((s) => ({
          lastProgress: clamped,
          lastProgressByLesson: lessonId
            ? { ...s.lastProgressByLesson, [lessonId]: clamped }
            : s.lastProgressByLesson,
        }));
      }
    });
    this.engine.addFinishedListener(() => {
      const finishedLessonId = this.currentLessonId;
      const finishedSession = this.currentSession;
      const window = this.finishedWindow(finishedSession);
      this.log('info', 'finished', { lessonId: finishedLessonId });
      // Natural completion → wipe the persisted resume position for the
      // finished lesson so the Continue row offers a fresh start.
      // OTHER lessons' entries are untouched.
      this.store.setState((s) => {
        const next = { ...s.lastProgressByLesson };
        if (finishedLessonId) delete next[finishedLessonId];
        return { lastProgress: 0, lastProgressByLesson: next };
      });
      this.finishedListeners.forEach((cb) => {
        try {
          cb(finishedLessonId, finishedSession);
        } catch {
          // Listener errors must not stop other subscribers from firing.
        }
      });
      // After the first finished meditation, never a talk, only in the foreground; it never
      // throws. The native finish path could not write this session's sample (access was not
      // granted yet): iOS native keeps it and writes it on the grant; elsewhere the prompt keeps it.
      void this.healthPrompt.afterSessionFinished(finishedSession, window);
    });
  }

  /** The finished session's mindful-minutes window, when it played at all. */
  private finishedWindow(session: NowPlayingSnapshot | null): MindfulWindow | null {
    const startMs = this.sessionStartedAt;
    if (!session || startMs === null) return null;
    return { id: session.clientSessionId, startMs, endMs: this.now() };
  }

  private async ensureStoreHydrated(): Promise<void> {
    if (this.store.getState().hasHydrated) return;
    // Subscribe to the hydration callback if the persist middleware
    // hasn't fired it yet. Once `hasHydrated` flips, resolve.
    await new Promise<void>((resolve) => {
      const unsub = this.store.subscribe((state, prev) => {
        if (state.hasHydrated && !prev.hasHydrated) {
          unsub();
          resolve();
        }
      });
      // Race-safety: if hydration finished between our initial check
      // and the subscribe call, resolve immediately.
      if (this.store.getState().hasHydrated) {
        unsub();
        resolve();
      }
    });
  }

  async loadSession(args: LoadSessionArgs): Promise<void> {
    this.attachListeners();
    this.log('info', 'loadSession', {
      lessonId: args.lessonId,
      chunkCount: args.chunks.length,
      targetDurationMs: args.targetDurationMs,
      currentLessonId: this.currentLessonId,
    });

    // Wait for the persist middleware to finish reading storage.
    // Without this, a cold-launch tap on the Continue row reads the
    // default `lastProgress: 0` instead of the persisted resume value
    // and the SDK silently starts from chunk 1 — the user never
    // resumes mid-session.
    // Snapshot the generation BEFORE the hydration await. stop() (and any newer load) bumps
    // it, so a load still waiting here when the user ends the session gives up instead of
    // claiming the lesson and preparing audio afterwards.
    const entryGeneration = this.loadGeneration;
    await this.ensureStoreHydrated();
    if (this.loadGeneration !== entryGeneration) return;

    // Capture the resume position from the per-lesson map. Lesson A's
    // progress survives even when the user switches to B and back —
    // the entry for B doesn't touch A's saved position. The top-level
    // lastProgress mirrors the current session's entry for the
    // surfaces that read it (MiniPlayer / Continue / Home).
    const store = this.store.getState();
    const persistedLastProgress = store.lastProgressByLesson[args.lessonId] ?? 0;
    const shouldResume = persistedLastProgress > 0;
    const resumeProgress = shouldResume ? persistedLastProgress : 0;

    // Always refresh the snapshot so cross-screen surfaces show the latest
    // title / meta even when the audio engine is already loaded. Mint a stable
    // clientSessionId ONLY for a genuinely new session (different lesson, or a
    // fresh start after stop/finish) so meditation_sessions has one idempotency
    // key per session; a same-lesson re-bind (Player remount mid-session)
    // preserves the existing id so a re-fired finish can't double-count.
    // Reuse the id ONLY for a same-lesson re-bind of a still-active session.
    // `currentLessonId` is NOT cleared on natural finish, so without the
    // 'finished' check a replay of the just-finished lesson would reuse the old
    // id and recordSession's upsert would drop it as a duplicate (losing a real
    // session). A finished prior session ⇒ mint a fresh id.
    const sameLessonActive = isLoadedSessionReusable(
      this.currentLessonId,
      args.lessonId,
      store.playbackState,
      this.inFlightLessonId,
    );
    const existingId = sameLessonActive ? store.nowPlaying?.clientSessionId : undefined;
    const clientSessionId = existingId && existingId.length > 0 ? existingId : this.randomId();
    this.store.setState({
      nowPlaying: { ...args.snapshot, clientSessionId },
    });

    // Same decision as the id reuse above: a finished or failed session is prepared again.
    if (sameLessonActive) {
      this.refreshCurrentSession(args.lessonId, { ...args.snapshot, clientSessionId });
      return;
    }
    const loadGeneration = this.loadGeneration + 1;
    this.loadGeneration = loadGeneration;
    this.inFlightLessonId = args.lessonId;

    if (this.currentLessonId) {
      await this.engine.stop().catch(() => {});
      // Stop ambient playback for the outgoing lesson only. Do not
      // clearAvailability here — a router may reuse the player screen
      // when switching lessons, so setAmbientUrl is not guaranteed to
      // run again unless the player effects key off `id`. Clearing
      // availability races with that republication and leaves the
      // toggle hidden for the rest of the session.
      await this.stopAmbientLayer();
      // A newer loadSession started while the stop was awaited. It owns the session now;
      // continuing would claim currentLessonId for this stale lesson.
      if (this.loadGeneration !== loadGeneration) return;
    }
    this.currentLessonId = args.lessonId;
    this.currentSession = { ...args.snapshot, clientSessionId };
    // The session id rides along so native stamps it on the mindful sample (dedupe on rewrite).
    const load: LoadSessionArgs = { ...args, metadata: { ...args.metadata, sessionId: clientSessionId } };
    this.currentLoad = load;
    this.resignUsed = false;
    this.recovering = false;
    this.wasPlaying = false;
    this.sessionStartedAt = null;
    this.isPrepared = false;
    this.pendingSeekFraction = null;
    this.pendingSeekUntil = 0;
    // Fresh lesson starts at zero; same lesson after relaunch preserves
    // its resume point, including if prepare fails.
    this.store.setState({
      progress: resumeProgress,
      lastProgress: resumeProgress,
      playbackState: 'loading',
    });
    this.lastProgressWriteAt = 0;

    try {
      this.log('info', 'prepare:start', {
        lessonId: args.lessonId,
        shouldResume,
        resumeProgress,
      });
      await this.prepareAndStart(load, loadGeneration, {
        resumeAt: shouldResume ? persistedLastProgress : null,
        play: !!args.autoplay,
      });
    } finally {
      // Settled. Only the newest load clears the marker; a superseded one leaves the newer
      // load's lesson in place.
      if (this.loadGeneration === loadGeneration) this.inFlightLessonId = null;
    }
  }

  /** Whether this load generation still owns the engine for `lessonId`. */
  private owns(generation: number, lessonId: string): boolean {
    return this.loadGeneration === generation && this.currentLessonId === lessonId;
  }

  /**
   * Prepares `args` and starts it per `plan`. A rejected prepare is reported, then retried once
   * with re-signed audio when the load allows it; otherwise the session shows as failed.
   */
  private async prepareAndStart(args: LoadSessionArgs, generation: number, plan: StartPlan): Promise<void> {
    try {
      await this.engine.prepare([...args.chunks], args.targetDurationMs, args.metadata);
      if (!this.owns(generation, args.lessonId)) return;
      this.isPrepared = true;
      // A recovery is over once its prepare succeeds: a failure during the resume seek or play is
      // a new failure of the recovered session, reported and handled, not one of the old session.
      this.recovering = false;
      this.log('info', 'prepare:ok', { lessonId: args.lessonId });
      if (plan.resumeAt !== null && plan.resumeAt > 0) this.seek(plan.resumeAt);
      // Checked again right before playing: a stop or a newer load in between must not have this
      // start audio for a session it no longer owns.
      if (plan.play && this.owns(generation, args.lessonId)) await this.play();
    } catch (err) {
      this.log('error', 'prepare:FAILED', {
        lessonId: args.lessonId,
        error: err instanceof Error ? err.message : String(err),
      });
      // A newer loadSession (or a stop) may have started meanwhile. Only the owner cleans up;
      // otherwise the cleanup would clobber the concurrent session's audio and store state.
      if (!this.owns(generation, args.lessonId)) return;
      // Surface the failure to the reporter: every silent catch here was
      // making playback errors invisible in production.
      this.report(err, {
        tags: { area: 'playback', stage: 'prepare' },
        extra: {
          lessonId: args.lessonId,
          chunkCount: args.chunks.length,
          targetDurationMs: args.targetDurationMs,
          firstChunkUrl: redactUrl(args.chunks[0]?.url),
        },
      });
      if (this.canResign()) {
        await this.resignAndRestart(generation, plan);
        return;
      }
      await this.failSession();
    }
  }

  /**
   * Marks the current session failed and releases it. The store shows the failure at once; the
   * soundscape's native stop is awaited after.
   */
  private async failSession(): Promise<void> {
    this.recovering = false;
    this.currentLessonId = null;
    this.currentSession = null;
    this.currentLoad = null;
    this.isPrepared = false;
    this.sessionStartedAt = null;
    // Stop the ambient player for the dead session, but keep the URL
    // + isAvailable flag intact — those are set independently via
    // setAmbientUrl() and shouldn't be wiped by a transient lesson
    // load failure (next attempt should find the rain toggle still
    // configured).
    const ambientStopped = this.stopAmbientLayer();
    this.store.setState({
      playbackState: 'failed',
      isPlaying: false,
      ambientOn: false,
    });
    await ambientStopped;
  }

  private canResign(): boolean {
    return !!this.currentLoad?.resign && !this.resignUsed && !this.recovering;
  }

  /**
   * A mid-session failure: resume where the listener was, playing if it was playing.
   * sessionStartedAt is kept, so the JS mindful window covers the whole session. The re-prepare is
   * marked `resume`, so native keeps its own session start too and its sample covers the whole
   * session as well.
   */
  private async recover(): Promise<void> {
    const progress = this.store.getState().progress;
    const resumeAt = typeof progress === 'number' ? progress : null;
    await this.resignAndRestart(this.loadGeneration, { resumeAt, play: this.wasPlaying });
  }

  /**
   * Signs the session's audio again (once per session) and prepares it again. The screen and
   * the mini player show 'loading' meanwhile; a stop or another load abandons it.
   */
  private async resignAndRestart(generation: number, plan: StartPlan): Promise<void> {
    const load = this.currentLoad;
    if (!load?.resign) return;
    this.resignUsed = true;
    this.recovering = true;
    this.isPrepared = false;
    this.log('info', 'resign: failed session, signing again', { lessonId: load.lessonId });
    this.store.setState({ playbackState: 'loading', isPlaying: false });
    let chunks: readonly ChunkSpec[];
    try {
      chunks = await load.resign();
    } catch (err) {
      this.log('error', 'resign: failed', { error: err instanceof Error ? err.message : String(err) });
      if (this.owns(generation, load.lessonId)) await this.failSession();
      return;
    }
    if (!this.owns(generation, load.lessonId)) return;
    // `resume` tells native this is the same session: it keeps its start when the chunks match.
    const next: LoadSessionArgs = { ...load, chunks, metadata: { ...load.metadata, resume: true } };
    this.currentLoad = next;
    try {
      await this.prepareAndStart(next, generation, plan);
    } finally {
      if (this.loadGeneration === generation) this.recovering = false;
    }
  }

  /**
   * Changes the length of the session already loaded: prepares it again at
   * `targetDurationMs` and resumes at the start of the chunk the listener was in, playing if it
   * was playing. It stays the same session: the clientSessionId and the JS mindful window's start
   * are kept, and the prepare is marked `resume` with the same chunks, so native keeps its start
   * too. No finish fires, so the session is counted once and its mindful minutes written once,
   * when it finishes. Ignored unless the session is prepared and the length differs.
   */
  async retargetSession(args: RetargetArgs): Promise<void> {
    const load = this.currentLoad;
    const session = this.currentSession;
    if (!load || !session || this.currentLessonId !== args.lessonId) return;
    if (!this.isPrepared || this.recovering || load.targetDurationMs === args.targetDurationMs) return;
    const resumeAt = chunkStartFraction(
      load.chunks.map((c) => c.durationMs),
      load.targetDurationMs,
      args.targetDurationMs,
      this.store.getState().progress,
    );
    const generation = this.loadGeneration + 1;
    this.loadGeneration = generation;
    // An unset length is written as undefined, which the persisted snapshot drops.
    const nextSession: NowPlayingSnapshot = {
      ...session,
      totalSeconds: args.totalSeconds,
      sessionMinutes: args.sessionMinutes,
    };
    this.currentSession = nextSession;
    const next: LoadSessionArgs = {
      ...load,
      targetDurationMs: args.targetDurationMs,
      metadata: { ...load.metadata, resume: true },
    };
    this.currentLoad = next;
    this.isPrepared = false;
    this.pendingSeekFraction = null;
    this.pendingSeekUntil = 0;
    this.log('info', 'retarget', { lessonId: args.lessonId, targetDurationMs: args.targetDurationMs, resumeAt });
    this.store.setState((s) => ({
      nowPlaying: s.nowPlaying?.clientSessionId === session.clientSessionId ? nextSession : s.nowPlaying,
      playbackState: 'loading',
      isPlaying: false,
      progress: resumeAt,
      lastProgress: resumeAt,
      lastProgressByLesson: { ...s.lastProgressByLesson, [args.lessonId]: resumeAt },
    }));
    await this.prepareAndStart(next, generation, { resumeAt, play: this.wasPlaying });
  }

  async play(): Promise<void> {
    try {
      await this.engine.play();
    } catch {
      // SDK reports the failure via its state listener.
    }
  }

  pause(): void {
    this.engine.pause();
  }

  /**
   * The chunks of `lessonId`'s session when the engine holds it in progress, as loadSession would
   * reuse it; otherwise undefined. A reopen reads its composition from here, bell included, so a
   * setting changed since never shows a length the audio does not have.
   */
  loadedChunks(lessonId: string): readonly ChunkSpec[] | undefined {
    const reusable = isLoadedSessionReusable(
      this.currentLessonId,
      lessonId,
      this.store.getState().playbackState,
      this.inFlightLessonId,
    );
    return reusable ? this.currentLoad?.chunks : undefined;
  }

  async stop(): Promise<void> {
    // Invalidate every pending loadSession, including one still awaiting hydration: they all
    // compare against loadGeneration before claiming the lesson or finishing prepare.
    this.loadGeneration += 1;
    this.inFlightLessonId = null;
    this.stopInFlight = true;
    this.ambientStopRequested = true;
    const stoppedLessonId = this.currentLessonId;
    await this.engine.stop().catch(() => {});
    await this.stopAmbientLayer({ clearAvailability: true });
    this.currentLessonId = null;
    this.currentSession = null;
    this.currentLoad = null;
    this.recovering = false;
    this.sessionStartedAt = null;
    this.stopInFlight = false;
    this.isPrepared = false;
    this.pendingSeekFraction = null;
    this.pendingSeekUntil = 0;
    this.lastProgressWriteAt = 0;
    // Reset session state. nowPlaying intentionally stays so the
    // Continue row + MiniPlayer keep offering a re-enter point — stop
    // is "end this session" not "forget this lesson". Clear the resume
    // entry for the stopped lesson only; other lessons keep theirs.
    this.store.setState((s) => {
      const next = { ...s.lastProgressByLesson };
      if (stoppedLessonId) delete next[stoppedLessonId];
      return {
        playbackState: 'idle',
        isPlaying: false,
        progress: 0,
        lastProgress: 0,
        lastProgressByLesson: next,
        ambientOn: false,
      };
    });
  }

  async toggle(): Promise<void> {
    const state = this.store.getState().playbackState;
    if (state === 'playing') this.pause();
    else await this.play();
  }

  /**
   * Seek to a fraction (0..1) of the full composed session. Bridges to
   * ComposedStrategy.seek(to:) which handles cross-chunk resolution.
   * No-op when the engine is idle. Optimistically writes the fraction
   * into the store so the scrubber doesn't snap back while waiting for
   * the next progress event.
   */
  seek(fraction: number): void {
    if (!this.currentLessonId || !this.isPrepared) return;
    const clamped = clamp01(fraction);
    const now = this.now();
    const lessonId = this.currentLessonId;
    this.pendingSeekFraction = clamped;
    this.pendingSeekUntil = now + SEEK_PROGRESS_SETTLE_MS;
    // Mirror into both `lastProgress` (current session) and the
    // per-lesson map so a relaunch or lesson switch resumes from the
    // post-seek position, not the pre-seek one.
    this.store.setState((s) => ({
      progress: clamped,
      lastProgress: clamped,
      lastProgressByLesson: { ...s.lastProgressByLesson, [lessonId]: clamped },
    }));
    this.lastProgressWriteAt = now;
    this.engine.seek(clamped);
  }

  // ── ambient layer ───────────────────────────────────────────────────

  setAmbientUrl(url: string | null): void {
    if (url !== this.ambientUrl) {
      this.ambientGeneration += 1;
      this.ambientUrl = url;
      if (this.ambientOn || this.ambientToggleInFlight) {
        void this.stopAmbientLayer();
      }
    }
    // Always flush so a new lesson with the same ambient asset still updates UI.
    this.store.setState({
      ambientAvailable: Boolean(url),
      ambientOn: this.ambientOn,
    });
  }

  async ambientToggle(volume: number = this.ambientVolume): Promise<void> {
    const ambientUrl = this.ambientUrl;
    if (!ambientUrl) return;
    if (this.stopInFlight) return;
    if (this.ambientToggleInFlight) return;
    const ambientGeneration = this.ambientGeneration;
    this.ambientToggleInFlight = true;
    this.ambientStopRequested = false;

    try {
      if (this.ambientOn) {
        await this.engine.stopAmbient().catch(() => {});
        this.ambientOn = false;
      } else {
        try {
          this.ambientVolume = clamp01(volume);
          await this.engine.startAmbient(ambientUrl, this.ambientVolume);
          if (
            this.stopInFlight ||
            this.ambientStopRequested ||
            this.ambientUrl !== ambientUrl ||
            this.ambientGeneration !== ambientGeneration
          ) {
            await this.engine.stopAmbient().catch(() => {});
            this.ambientOn = false;
          } else {
            this.ambientOn = true;
          }
        } catch {
          this.ambientOn = false;
        }
      }
    } finally {
      this.ambientToggleInFlight = false;
      this.store.setState({ ambientOn: this.ambientOn });
    }
  }

  getAmbientVolume(): number {
    return this.ambientVolume;
  }

  setAmbientVolume(volume: number): void {
    this.ambientVolume = clamp01(volume);
    this.engine.setAmbientVolume(this.ambientVolume);
  }

  private async stopAmbientLayer(options: { clearAvailability?: boolean } = {}): Promise<void> {
    this.ambientGeneration += 1;
    const shouldStopAmbient = this.ambientOn || this.ambientToggleInFlight;
    this.ambientOn = false;
    if (options.clearAvailability) {
      this.ambientUrl = null;
      this.store.setState({ ambientOn: false, ambientAvailable: false });
    } else {
      this.store.setState({ ambientOn: false });
    }
    if (shouldStopAmbient) {
      await this.engine.stopAmbient().catch(() => {});
    }
  }

  // ── health ──────────────────────────────────────────────────────────

  /**
   * Asks for HealthKit (Health Connect) write access for mindful-minutes samples: Settings'
   * Connect button. iOS shows its sheet only the first time; later calls return the cached
   * status. Otherwise the manager asks once, after the first meditation finishes, never as the
   * player opens. The engine writes a sample on natural finish when access is granted and the
   * session metadata's `writeHealthKit` flag is true (default).
   */
  async requestHealthAuthorization(): Promise<boolean> {
    return this.healthPrompt.request();
  }

  /** A re-bind of the loaded lesson refreshes the snapshot a finish will carry. */
  private refreshCurrentSession(lessonId: string, session: NowPlayingSnapshot): void {
    if (this.currentLessonId === lessonId) this.currentSession = session;
  }

  // ── observers ───────────────────────────────────────────────────────

  get currentLesson(): string | null {
    return this.currentLessonId;
  }

  addFinishedListener(cb: FinishedListener): () => void {
    this.finishedListeners.add(cb);
    return () => {
      this.finishedListeners.delete(cb);
    };
  }
}

/** A playback manager over the app's engine, store and services. */
export function createPlaybackManager(deps: PlaybackManagerDeps): PlaybackManager {
  return new SessionManager(deps);
}
