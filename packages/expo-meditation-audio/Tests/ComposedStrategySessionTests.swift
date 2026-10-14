import Combine
import XCTest
@testable import MeditationAudioKit

/// Session-level behaviour: one audio session claim, Now Playing, remote commands, keep-alive,
/// preloading, gaps, seeking across chunks and gaps, interruptions and error retry.
/// Chunks a=10s, b=20s, c=30s with a 40s gap: a [0,10), gap [10,50), b [50,70), gap [70,110),
/// c [110,140).
@MainActor
final class ComposedStrategySessionTests: XCTestCase {

    private var services: InertSessionServices!
    private var engines: [MockAudioEngine] = []
    private var failuresLeft: [String: Int] = [:]
    private var cancellables: Set<AnyCancellable> = []

    override func setUp() async throws {
        try await super.setUp()
        services = InertSessionServices()
        engines = []
        failuresLeft = [:]
    }

    override func tearDown() async throws {
        cancellables.removeAll()
        try await super.tearDown()
    }

    // MARK: - Helpers

    private func chunk(_ id: String, _ order: Int, _ duration: Double) -> Chunk {
        Chunk(
            id: id, meditationId: nil,
            audioUrl: URL(string: "https://example.com/\(id).mp3")!,
            duration: duration, themes: [], order: order, function: .body, subtypeId: nil
        )
    }

    private func make(gap: TimeInterval = 40, measured: [String: Double] = [:]) -> ComposedStrategy {
        let durations = ["a": 10.0, "b": 20.0, "c": 30.0].merging(measured) { $1 }
        return ComposedStrategy(
            chunks: [chunk("a", 0, 10), chunk("b", 1, 20), chunk("c", 2, 30)],
            silenceBetweenChunks: gap,
            title: "Evening Calm",
            services: services.services,
            audioEngineFactory: { [unowned self] in
                let engine = MockAudioEngine()
                engine.onLoad = { [unowned self] url, engine in
                    let id = url.deletingPathExtension().lastPathComponent
                    if let left = self.failuresLeft[id], left > 0 {
                        self.failuresLeft[id] = left - 1
                        throw AudioEngineError.downloadFailed(NSError(domain: "Test", code: 1))
                    }
                    engine.duration = durations[id] ?? 0
                }
                self.engines.append(engine)
                return engine
            }
        )
    }

    private func settle(until condition: () -> Bool = { false }) async {
        for _ in 0 ..< 50 where !condition() {
            await Task.yield()
        }
    }

    private func engine(for id: String) -> MockAudioEngine? {
        engines.last { $0.loadedURL?.lastPathComponent == "\(id).mp3" && !$0.isStopped }
    }

    /// Plays chunk a to its end and returns with the playhead at the start of the first gap.
    private func playIntoFirstGap(_ s: ComposedStrategy) async throws {
        try await s.prepare()
        s.play()
        // Wait until the strategy holds the preload (or recorded its failure), not merely until
        // the mock finished loading.
        await settle { s.preloaded?.index == 1 || s.failedPreloads.contains(1) }
        engine(for: "a")?.simulateFinish()
    }

    private func endGap(_ s: ComposedStrategy, afterAdvancing seconds: TimeInterval) {
        services.clock += seconds
        s.scheduleGapTimer()
    }

    // MARK: - Audio session, Now Playing, remote commands

    func testPrepareConfiguresButDoesNotActivateTheSession() async throws {
        let s = make()
        try await s.prepare()
        XCTAssertEqual(services.configurations, 1)
        XCTAssertEqual(services.activations, 0)
        XCTAssertEqual(services.nowPlayingBegins, 0)
    }

    func testPlayActivatesAndRegistersSessionServicesOnce() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        s.pause()
        s.play()
        XCTAssertEqual(services.activations, 2)
        XCTAssertEqual(services.registrations, 1)
        XCTAssertEqual(services.nowPlayingBegins, 1)
        XCTAssertEqual(services.skipInterval, 15)
        XCTAssertTrue(services.keepAliveRunning)
    }

    func testPauseStopsKeepAliveAndReportsRateZero() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        s.pause()
        XCTAssertFalse(services.keepAliveRunning)
        XCTAssertEqual(services.lastNowPlaying?.rate, 0)
        XCTAssertEqual(services.lastNowPlaying?.duration ?? 0, 140, accuracy: 0.001)
    }

    func testNowPlayingReportsSessionPositionNotChunkPosition() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        endGap(s, afterAdvancing: 40)
        engine(for: "b")?.currentTime = 5
        s.publishNowPlaying()
        XCTAssertEqual(services.lastNowPlaying?.elapsed ?? 0, 55, accuracy: 0.001)
        XCTAssertEqual(services.lastNowPlaying?.duration ?? 0, 140, accuracy: 0.001)
    }

    func testStopReleasesTheSession() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        s.stop()
        XCTAssertEqual(services.deactivations, 1)
        XCTAssertTrue(services.nowPlayingEnded)
        XCTAssertNil(services.handlers)
        XCTAssertFalse(services.keepAliveRunning)
    }

    func testFinishReleasesTheSessionAndReportsFullProgress() async throws {
        let s = make(gap: 0)
        try await s.prepare()
        s.play()
        for id in ["a", "b", "c"] {
            await settle { self.engine(for: id)?.isPlaying == true }
            engine(for: id)?.simulateFinish()
        }
        XCTAssertEqual(s.state, .finished)
        XCTAssertEqual(s.progressSubject.value, 1)
        XCTAssertEqual(services.deactivations, 1)
        XCTAssertFalse(services.keepAliveRunning)
    }

    // MARK: - Preload

    func testPlayingAChunkPreloadsTheNextAndPrefetchesTheOneAfter() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        await settle { self.engine(for: "b") != nil }
        XCTAssertNotNil(engine(for: "b"))
        XCTAssertFalse(engine(for: "b")?.isPlaying ?? true)
        await settle { !self.services.prefetched.isEmpty }
        XCTAssertEqual(services.prefetched.map(\.lastPathComponent), ["c.mp3"])
    }

    func testGapEndPlaysThePreloadedEngineWithoutReloading() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        let preloaded = engine(for: "b")
        let created = engines.count
        endGap(s, afterAdvancing: 40)
        XCTAssertEqual(engines.count, created + 0, "no new engine for b")
        XCTAssertTrue(preloaded?.isPlaying ?? false)
        XCTAssertEqual(s.cursor, .chunk(1))
    }

    func testFailedPreloadIsRetriedAtTheTransition() async throws {
        failuresLeft["b"] = 1
        let s = make()
        try await playIntoFirstGap(s)
        endGap(s, afterAdvancing: 40)
        await settle { self.engine(for: "b")?.isPlaying == true }
        XCTAssertTrue(engine(for: "b")?.isPlaying ?? false)
        XCTAssertEqual(s.state, .playing)
    }

    func testFailedPreloadAndFailedRetryEmitError() async throws {
        failuresLeft["b"] = 2
        let s = make()
        try await playIntoFirstGap(s)
        endGap(s, afterAdvancing: 40)
        await settle { if case .error = s.state { return true } else { return false } }
        guard case let .error(message) = s.state else { return XCTFail("expected error, got \(s.state)") }
        XCTAssertFalse(message.isEmpty)
        XCTAssertEqual(services.deactivations, 1)
    }

    func testFirstChunkLoadRetriesOnceBeforeFailing() async throws {
        failuresLeft["a"] = 1
        let s = make()
        try await s.prepare()
        XCTAssertEqual(s.state, .ready)
    }

    // MARK: - Gaps

    func testPauseInsideAGapFreezesTheGapClock() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        services.clock += 12
        XCTAssertEqual(s.sessionTime, 22, accuracy: 0.001)
        s.pause()
        services.clock += 300
        XCTAssertEqual(s.sessionTime, 22, accuracy: 0.001)
        s.play()
        services.clock += 3
        XCTAssertEqual(s.sessionTime, 25, accuracy: 0.001)
    }

    func testGapKeepsRateOneWhilePlaying() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        services.clock += 5
        s.publishNowPlaying()
        XCTAssertEqual(services.lastNowPlaying?.rate, 1)
        XCTAssertEqual(services.lastNowPlaying?.elapsed ?? 0, 15, accuracy: 0.001)
    }

    func testResumeInsideAGapDoesNotReplayTheFinishedChunk() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        s.pause()
        s.play()
        XCTAssertFalse(engine(for: "a")?.isPlaying ?? false)
        guard case .gap = s.cursor else { return XCTFail("expected gap, got \(s.cursor)") }
    }

    // MARK: - Skip and seek

    func testBackFifteenFromTheNextChunkCrossesBackIntoTheGap() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        endGap(s, afterAdvancing: 40)
        s.skip(by: -15)
        XCTAssertEqual(s.sessionTime, 35, accuracy: 0.001)
        guard case let .gap(index, _) = s.cursor else { return XCTFail("expected gap") }
        XCTAssertEqual(index, 0)
        XCTAssertEqual(s.preloaded?.index, 1, "chunk b stays ready for the end of the gap")
    }

    func testBackFifteenAcrossAShortGapReachesThePreviousChunk() async throws {
        let s = make(gap: 5)
        try await playIntoFirstGap(s)
        endGap(s, afterAdvancing: 5)
        engine(for: "b")?.currentTime = 1 // session 16s
        s.skip(by: -15)
        await settle { s.cursor == .chunk(0) }
        XCTAssertEqual(s.cursor, .chunk(0))
        XCTAssertEqual(s.sessionTime, 1, accuracy: 0.001)
        XCTAssertTrue(s.current?.engine.isPlaying ?? false)
    }

    func testForwardFifteenInsideALongGapAdvancesFifteenSeconds() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        services.clock += 2
        s.skip(by: 15)
        XCTAssertEqual(s.sessionTime, 27, accuracy: 0.001)
        guard case .gap = s.cursor else { return XCTFail("expected gap") }
    }

    func testSeekDuringAGapIntoTheNextChunkPlaysIt() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        s.seek(to: 55.0 / 140.0)
        XCTAssertEqual(s.cursor, .chunk(1))
        XCTAssertTrue(engine(for: "b")?.isPlaying ?? false)
        XCTAssertEqual(engine(for: "b")?.currentTime ?? 0, 5, accuracy: 0.001)
    }

    func testSeekWhilePausedStaysPaused() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        s.pause()
        s.seek(to: 55.0 / 140.0)
        XCTAssertEqual(s.state, .paused)
        XCTAssertFalse(engine(for: "b")?.isPlaying ?? true)
    }

    // MARK: - Remote commands

    func testRemoteCommandsRouteThroughTheStrategy() async throws {
        let s = make()
        var states: [PlaybackState] = []
        s.statePublisher.sink { states.append($0) }.store(in: &cancellables)
        try await s.prepare()
        s.play()
        let handlers = try XCTUnwrap(services.handlers)
        XCTAssertTrue(handlers.pause())
        XCTAssertEqual(states.last, .paused)
        XCTAssertTrue(handlers.togglePlayPause())
        XCTAssertEqual(states.last, .playing)
        XCTAssertTrue(handlers.seek(30))
        XCTAssertEqual(s.sessionTime, 30, accuracy: 0.001, "scrub position is session-relative")
        XCTAssertTrue(handlers.skip(-15))
        XCTAssertEqual(s.sessionTime, 15, accuracy: 0.001)
    }

    func testRemoteCommandsAfterStopFail() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        let handlers = try XCTUnwrap(services.handlers)
        s.stop()
        XCTAssertFalse(handlers.play())
    }

    // MARK: - Interruptions

    func testInterruptionInsideAGapPausesAndResumes() async throws {
        let s = make()
        try await playIntoFirstGap(s)
        services.onEvent?(.interruptionBegan)
        XCTAssertEqual(s.state, .paused)
        services.clock += 60
        XCTAssertEqual(s.sessionTime, 10, accuracy: 0.001)
        services.onEvent?(.interruptionEnded(shouldResume: true))
        XCTAssertEqual(s.state, .playing)
    }

    func testInterruptionEndingWithoutResumeStaysPausedAndKeepsTheSession() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        services.onEvent?(.interruptionBegan)
        services.onEvent?(.interruptionEnded(shouldResume: false))
        XCTAssertEqual(s.state, .paused)
        XCTAssertEqual(services.deactivations, 0)
    }

    func testUserPauseDuringInterruptionIsNotUndone() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        services.onEvent?(.interruptionBegan)
        s.pause()
        services.onEvent?(.interruptionEnded(shouldResume: true))
        XCTAssertEqual(s.state, .paused)
    }

    func testOutputLossPauses() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        services.onEvent?(.outputLost)
        XCTAssertEqual(s.state, .paused)
    }

    // MARK: - Decode errors

    func testDecodeErrorRetriesOnceAtTheSamePosition() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        let first = try XCTUnwrap(engine(for: "a"))
        first.currentTime = 4
        s.publishProgress() // a progress tick; the failed player resets its own position
        first.simulateDecodeError()
        await settle { self.engine(for: "a")?.isPlaying == true }
        let retry = try XCTUnwrap(engine(for: "a"))
        XCTAssertFalse(retry === first)
        XCTAssertEqual(retry.currentTime, 4, accuracy: 0.001)
        XCTAssertEqual(s.state, .playing)
    }

    func testSecondDecodeErrorEmitsErrorWithMessage() async throws {
        let s = make()
        try await s.prepare()
        s.play()
        engine(for: "a")?.simulateDecodeError()
        await settle { self.engine(for: "a")?.isPlaying == true }
        engine(for: "a")?.simulateDecodeError()
        guard case let .error(message) = s.state else { return XCTFail("expected error, got \(s.state)") }
        XCTAssertTrue(message.contains("decode"))
        XCTAssertTrue(services.nowPlayingEnded)
    }

    // MARK: - Totals

    func testMeasuredLengthsNeverChangeTheSessionTotal() async throws {
        let s = make(measured: ["a": 9.4, "b": 21])
        try await playIntoFirstGap(s)
        XCTAssertEqual(s.duration, 140, accuracy: 0.001)
        // a measured 9.4s: the gap after it is 40.6s, and its first instant is session 9.4s.
        XCTAssertEqual(s.sessionTime, 9.4, accuracy: 0.001)
        endGap(s, afterAdvancing: 40.6)
        XCTAssertEqual(s.cursor, .chunk(1))
        XCTAssertEqual(s.sessionTime, 50, accuracy: 0.001)
    }
}
