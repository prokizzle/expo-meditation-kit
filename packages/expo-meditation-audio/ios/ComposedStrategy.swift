//
//  ComposedStrategy.swift
//  FeelingMindful
//
//  Playback strategy for composed multi-chunk meditation audio.
//

import Combine
import Foundation
import os

// MARK: - ComposedStrategy

/// Plays a composed meditation: chunks in order with silence gaps between them.
///
/// The strategy is the session controller. It owns, for the whole meditation, the audio session
/// claim (activated on play, released on stop, finish or error), session-level Now Playing,
/// the remote commands and the silence keep-alive. Per-chunk engines only play audio.
///
/// Every position is session-relative (`SessionTimeline`), including positions inside silence
/// gaps, whose time runs on a pausable `GapClock`. While chunk N plays, chunk N+1 is preloaded
/// so the transition has no dead air.
@MainActor
final class ComposedStrategy: PlaybackStrategy {
    // MARK: - Types

    /// What the playhead is on.
    enum Cursor: Equatable {
        /// Chunk `index`; `current` holds its engine.
        case chunk(Int)
        /// The silence after chunk `afterChunk`.
        case gap(afterChunk: Int, clock: GapClock)
        /// Chunk `index` is loading and will start at `offset`.
        case loading(Int, offset: TimeInterval)
    }

    struct LoadedChunk {
        let index: Int
        let engine: AudioEngine
    }

    // MARK: - Constants

    static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "ComposedStrategy")
    static let fadeOutDuration: TimeInterval = 0.5
    static let skipInterval: TimeInterval = 15
    /// A position this close to a chunk's end counts as its end: AVAudioPlayer may never report
    /// finishing a play() that starts at, or within a few frames of, the end of the file.
    static let chunkEndTolerance: TimeInterval = 0.05
    private static let progressInterval: TimeInterval = 0.25
    private static let nowPlayingRefreshInterval: TimeInterval = 5

    // MARK: - Configuration

    let chunks: [Chunk]
    let silenceBetweenChunks: TimeInterval
    /// Title for Now Playing info (lock screen, Control Center).
    var nowPlayingTitle: String?
    let nowPlayingArtist: String
    let artworkURL: URL?
    let services: PlaybackSessionServices
    let audioEngineFactory: () -> AudioEngine

    // MARK: - Session State (shared with the extensions)

    private(set) var timeline: SessionTimeline
    var cursor: Cursor = .chunk(0)
    var current: LoadedChunk?
    var preloaded: LoadedChunk?
    var preloadTask: Task<Void, Never>?
    var preloadingIndex: Int?
    /// Warms the encrypted cache for the chunk after the preloaded one; cancelled with the session.
    var prefetchTask: Task<Void, Never>?
    /// The last chunk position seen by a progress tick, seek or load. A decode failure resets
    /// AVAudioPlayer's own position to 0, so its retry resumes from here.
    var lastChunkPosition: (index: Int, offset: TimeInterval)?
    /// Chunks whose preload failed: the transition load is their one retry.
    var failedPreloads: Set<Int> = []
    /// Chunks that already used their one decode retry.
    var retriedChunks: Set<Int> = []
    var loadTask: Task<Void, Never>?
    /// Bumped by every seek, stop and prepare; a load that finds it changed was superseded.
    var loadGeneration = 0
    /// Bumped by prepare and stop; invalidates preloads and the first-chunk load.
    var sessionGeneration = 0
    var gapTimer: Timer?
    var fadeOutTimer: Timer?
    private var progressTimer: Timer?
    private var lastNowPlayingRefresh: TimeInterval = 0
    /// True while the audio session, remote commands and Now Playing are held.
    private(set) var hasBegunSession = false
    /// Set when an interruption paused playback, so its end may resume it.
    var resumeAfterInterruption = false

    // MARK: - Publishers

    let stateSubject = CurrentValueSubject<PlaybackState, Never>(.idle)
    let progressSubject = CurrentValueSubject<Double, Never>(0)

    var statePublisher: AnyPublisher<PlaybackState, Never> {
        stateSubject.eraseToAnyPublisher()
    }

    var progressPublisher: AnyPublisher<Double, Never> {
        progressSubject.eraseToAnyPublisher()
    }

    var state: PlaybackState { stateSubject.value }

    // MARK: - Derived

    /// Session length: chunk slots plus silence gaps. Fixed for the session (see SessionTimeline).
    var duration: TimeInterval { timeline.total }

    /// Per-chunk metadata lengths, as the timeline lays them out.
    var chunkDurations: [TimeInterval] { timeline.slotDurations }

    /// True while a chunk is loading under the playhead: nothing is audible and time is frozen.
    var isLoadingCursor: Bool {
        if case .loading = cursor { return true }
        return false
    }

    /// The chunk under the playhead, if any.
    var currentChunk: Chunk? {
        let index: Int
        switch cursor {
        case let .chunk(i), let .loading(i, _): index = i
        case let .gap(i, _): index = i
        }
        return chunks.indices.contains(index) ? chunks[index] : nil
    }

    /// Session-relative playhead in seconds.
    var sessionTime: TimeInterval {
        switch cursor {
        case let .chunk(i):
            let offset = current?.index == i ? current?.engine.currentTime ?? 0 : 0
            return timeline.time(of: .chunk(index: i, offset: offset))
        case let .gap(i, clock):
            return timeline.time(of: .gap(afterChunk: i, elapsed: clock.elapsed(at: services.now())))
        case let .loading(i, offset):
            return timeline.time(of: .chunk(index: i, offset: offset))
        }
    }

    // MARK: - Initialization

    /// - Parameters:
    ///   - chunks: The audio chunks to play in sequence.
    ///   - silenceBetweenChunks: Seconds of silence between chunks, computed client-side.
    ///   - trailingSilence: Seconds of silence after the last chunk (a padded single-chunk session).
    ///   - title: Title for Now Playing.
    ///   - artist: Subtitle for Now Playing.
    ///   - artworkURL: The session cover for Now Playing; nil shows the app icon.
    ///   - services: Session-wide services; nil uses the live ones.
    ///   - audioEngineFactory: Creates one engine per chunk.
    init(
        chunks: [Chunk],
        silenceBetweenChunks: TimeInterval = 0,
        trailingSilence: TimeInterval = 0,
        title: String? = nil,
        artist: String = "",
        artworkURL: URL? = nil,
        services: PlaybackSessionServices? = nil,
        audioEngineFactory: @escaping () -> AudioEngine = { AVAudioEngineImpl() }
    ) {
        self.chunks = chunks.sorted { $0.order < $1.order }
        self.silenceBetweenChunks = max(0, silenceBetweenChunks)
        nowPlayingTitle = title
        nowPlayingArtist = artist
        self.artworkURL = artworkURL
        self.services = services ?? .live()
        self.audioEngineFactory = audioEngineFactory
        timeline = SessionTimeline(
            metadataDurations: self.chunks.map(\.duration),
            gap: self.silenceBetweenChunks,
            trailingSilence: trailingSilence
        )
    }

    /// Released without stop() (the module torn down by a JS reload or an OTA restart): end the
    /// session too, or the shared audio session keeps the meditation's claim and the lock screen
    /// keeps a dead Now Playing entry and dead remote commands. The last release may happen off
    /// the main thread, so the work is captured into locals and run on main.
    deinit {
        let leftovers = SessionLeftovers(
            timers: [progressTimer, gapTimer, fadeOutTimer].compactMap { $0 },
            tasks: [loadTask, preloadTask, prefetchTask].compactMap { $0 },
            engines: [current?.engine, preloaded?.engine].compactMap { $0 },
            services: hasBegunSession ? services : nil
        )
        runOnMain { leftovers.release() }
    }

    // MARK: - PlaybackStrategy

    func prepare() async throws {
        guard !chunks.isEmpty else {
            stateSubject.send(.error("No chunks to play"))
            throw ComposedStrategyError.noChunks
        }
        resetSession()
        let generation = sessionGeneration
        stateSubject.send(.loading)
        // Category only: preparing must not take the audio session from other apps.
        services.audioSession.configure()

        do {
            let engine = try await loadEngine(index: 0, attempts: 2) { [weak self] in
                self?.sessionGeneration == generation
            }
            // stop() or a newer prepare during the load: release this engine and stay quiet.
            guard generation == sessionGeneration else {
                engine.stop()
                throw CancellationError()
            }
            adopt(engine, index: 0)
            cursor = .chunk(0)
            stateSubject.send(.ready)
            progressSubject.send(0)
            Self.logger.debug("Prepared \(self.chunks.count, privacy: .public) chunks, total \(self.duration, privacy: .public)s")
        } catch {
            if generation == sessionGeneration, !(error is CancellationError) {
                stateSubject.send(.error(error.localizedDescription))
            }
            throw error
        }
    }

    func play() {
        resume()
    }

    /// Starts or resumes playback. Returns false when nothing will be audible: the state does
    /// not allow playing, or the system refused the audio session (a phone call, another app's
    /// non-mixable session). Then the state stays as it was, the gap clock does not run, and a
    /// remote command reports failure.
    @discardableResult
    func resume() -> Bool {
        guard state.isInteractable else {
            Self.logger.warning("Cannot play in state: \(String(describing: self.state), privacy: .public)")
            return false
        }
        guard services.audioSession.activate() else {
            Self.logger.error("Audio session refused activation; staying \(String(describing: self.state), privacy: .public)")
            // Repeat the state so a caller that assumed playing hears that it is not.
            stateSubject.send(state)
            return false
        }
        resumeAfterInterruption = false
        beginSessionIfNeeded()
        stateSubject.send(.playing)
        services.keepAlive.start()
        resumeCursor()
        startProgressTimer()
        publishNowPlaying()
        return true
    }

    func pause() {
        resumeAfterInterruption = false
        pauseInternal()
    }

    func stop() {
        resetSession()
        stateSubject.send(.idle)
        progressSubject.send(0)
        Self.logger.debug("Stopped playback")
    }

    func seek(to progress: Double) {
        guard state.isInteractable, duration > 0 else { return }
        seek(toTime: max(0, min(progress, 1)) * duration)
    }

    /// Skips `seconds` (negative skips back) from the playhead, across chunks and gaps.
    func skip(by seconds: TimeInterval) {
        guard state.isInteractable, duration > 0 else { return }
        seek(toTime: max(0, min(sessionTime + seconds, duration)))
    }

    // MARK: - Shared Internals

    /// Pauses without clearing `resumeAfterInterruption`.
    func pauseInternal() {
        guard state == .playing else { return }
        suspendCursor()
        services.keepAlive.stop()
        stateSubject.send(.paused)
        stopProgressTimer()
        publishProgress()
        publishNowPlaying()
    }

    func finish() {
        Self.logger.debug("All chunks finished")
        teardownPlayback()
        progressSubject.send(1.0)
        stateSubject.send(.finished)
    }

    /// A load or decode failure that survived its one retry.
    func fail(_ error: Error) {
        Self.logger.error("Playback failed: \(error.localizedDescription, privacy: .public)")
        teardownPlayback()
        stateSubject.send(.error(error.localizedDescription))
    }

    /// Records a decoded chunk length; refreshes Now Playing if that changed the total.
    func recordMeasured(_ index: Int, duration: TimeInterval) {
        if timeline.recordMeasured(index, duration: duration) { publishNowPlaying() }
    }

    func publishProgress() {
        noteChunkPosition()
        progressSubject.send(timeline.fraction(at: sessionTime))
    }

    /// Rate 0 while a chunk loads: session time is frozen then, and a rate of 1 would make the
    /// lock-screen clock run ahead and snap back when the load lands.
    func publishNowPlaying() {
        guard hasBegunSession else { return }
        lastNowPlayingRefresh = services.now()
        services.nowPlaying.update(
            elapsed: sessionTime,
            duration: duration,
            rate: state == .playing && !isLoadingCursor ? 1 : 0
        )
    }

    private func noteChunkPosition() {
        switch cursor {
        case let .chunk(i):
            guard let current, current.index == i else { return }
            lastChunkPosition = (i, current.engine.currentTime)
        case let .loading(i, offset):
            lastChunkPosition = (i, offset)
        case .gap:
            break
        }
    }

    // MARK: - Private

    private func beginSessionIfNeeded() {
        guard !hasBegunSession else { return }
        hasBegunSession = true
        services.audioSession.onEvent = { [weak self] in self?.handleAudioSessionEvent($0) }
        services.remoteCommands.register(skipInterval: Self.skipInterval, handlers: remoteCommandHandlers())
        services.nowPlaying.begin(title: nowPlayingTitle ?? "", artist: nowPlayingArtist, artworkURL: artworkURL)
    }

    private func endSession() {
        guard hasBegunSession else { return }
        hasBegunSession = false
        services.audioSession.onEvent = nil
        services.remoteCommands.unregister()
        services.nowPlaying.end()
        services.audioSession.deactivate()
    }

    /// Stops all audio and releases the session; keeps the cursor for the final state.
    private func teardownPlayback() {
        loadGeneration += 1
        sessionGeneration += 1
        cancelTasks()
        invalidateTimers()
        releaseEngines()
        services.keepAlive.stop()
        resumeAfterInterruption = false
        endSession()
    }

    private func resetSession() {
        teardownPlayback()
        cursor = .chunk(0)
        failedPreloads = []
        retriedChunks = []
        lastChunkPosition = nil
    }

    private func cancelTasks() {
        loadTask?.cancel()
        loadTask = nil
        preloadTask?.cancel()
        preloadTask = nil
        preloadingIndex = nil
        prefetchTask?.cancel()
        prefetchTask = nil
    }

    private func releaseEngines() {
        current?.engine.stop()
        current = nil
        preloaded?.engine.stop()
        preloaded = nil
    }

    private func invalidateTimers() {
        stopProgressTimer()
        gapTimer?.invalidate()
        gapTimer = nil
        fadeOutTimer?.invalidate()
        fadeOutTimer = nil
    }

    private func startProgressTimer() {
        stopProgressTimer()
        let timer = Timer(timeInterval: Self.progressInterval, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.progressTick() }
        }
        timer.tolerance = Self.progressInterval / 2
        RunLoop.main.add(timer, forMode: .common)
        progressTimer = timer
    }

    private func stopProgressTimer() {
        progressTimer?.invalidate()
        progressTimer = nil
    }

    private func progressTick() {
        guard state == .playing else { return }
        publishProgress()
        if services.now() - lastNowPlayingRefresh >= Self.nowPlayingRefreshInterval {
            publishNowPlaying()
        }
    }
}

/// What a released strategy still holds, ended on the main thread after it is gone.
private struct SessionLeftovers {
    let timers: [Timer]
    let tasks: [Task<Void, Never>]
    let engines: [AudioEngine]
    /// Set only when the session (audio session claim, Now Playing, remote commands) was begun.
    let services: PlaybackSessionServices?

    @MainActor
    func release() {
        timers.forEach { $0.invalidate() }
        tasks.forEach { $0.cancel() }
        engines.forEach { $0.stop() }
        guard let services else { return }
        services.keepAlive.stop()
        services.audioSession.onEvent = nil
        services.remoteCommands.unregister()
        services.nowPlaying.end()
        services.audioSession.deactivate()
    }
}
