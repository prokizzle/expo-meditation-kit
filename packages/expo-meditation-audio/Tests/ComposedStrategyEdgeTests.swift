import XCTest
@testable import MeditationAudioKit

/// Edge cases at the session's edges: teardown without stop, the session end, failed audio
/// session activation, loading positions, preload retries and decode retries.
/// Chunks a=10s, b=20s, c=30s with a 40s gap: a [0,10), gap [10,50), b [50,70), gap [70,110),
/// c [110,140).
@MainActor
final class ComposedStrategyEdgeTests: XCTestCase {

    private var fx: StrategyTestFixture!

    override func setUp() async throws {
        try await super.setUp()
        fx = StrategyTestFixture()
    }

    private var services: InertSessionServices { fx.services }

    // MARK: - Teardown without stop

    func testDroppingAPlayingStrategyReleasesTheSession() async throws {
        var s: ComposedStrategy? = fx.make()
        try await s?.prepare()
        s?.play()
        XCTAssertNotNil(services.handlers)
        s = nil
        XCTAssertEqual(services.deactivations, 1)
        XCTAssertTrue(services.nowPlayingEnded)
        XCTAssertNil(services.handlers)
        XCTAssertNil(services.onEvent)
        XCTAssertFalse(services.keepAliveRunning)
    }

    func testDroppingAStoppedStrategyDoesNotReleaseTwice() async throws {
        var s: ComposedStrategy? = fx.make()
        try await s?.prepare()
        s?.play()
        s?.stop()
        s = nil
        XCTAssertEqual(services.deactivations, 1)
    }

    // MARK: - Now Playing rate while loading

    func testNowPlayingRateIsZeroWhileAChunkLoadsAndOneWhenItLands() async throws {
        fx.loadDelays["c"] = 150_000_000
        let s = fx.make()
        try await s.prepare()
        s.play()
        s.seek(to: 115.0 / 140.0)
        guard case .loading = s.cursor else { return XCTFail("expected loading, got \(s.cursor)") }
        XCTAssertEqual(services.lastNowPlaying?.rate, 0)
        await fx.wait { s.cursor == .chunk(2) }
        XCTAssertEqual(s.cursor, .chunk(2))
        XCTAssertEqual(services.lastNowPlaying?.rate, 1)
        XCTAssertEqual(services.lastNowPlaying?.elapsed ?? 0, 115, accuracy: 0.001)
    }

    func testGapStartRepublishesNowPlaying() async throws {
        let s = fx.make()
        try await fx.playIntoFirstGap(s)
        XCTAssertEqual(services.lastNowPlaying?.elapsed ?? 0, 10, accuracy: 0.001)
        XCTAssertEqual(services.lastNowPlaying?.rate, 1)
    }

    // MARK: - Audio session activation

    func testPlayStaysReadyWhenTheAudioSessionCannotActivate() async throws {
        let s = fx.make()
        try await s.prepare()
        services.activationSucceeds = false
        XCTAssertFalse(s.resume())
        XCTAssertEqual(s.state, .ready)
        XCTAssertFalse(services.keepAliveRunning)
        XCTAssertFalse(fx.engine(for: "a")?.isPlaying ?? true)
        XCTAssertEqual(services.registrations, 0, "no Now Playing for a session that never sounded")
    }

    func testRemotePlayFailsWhenTheAudioSessionCannotActivate() async throws {
        let s = fx.make()
        try await s.prepare()
        s.play()
        s.pause()
        services.activationSucceeds = false
        let handlers = try XCTUnwrap(services.handlers)
        XCTAssertFalse(handlers.play())
        XCTAssertFalse(handlers.togglePlayPause())
        XCTAssertEqual(s.state, .paused)
        XCTAssertFalse(services.keepAliveRunning)
    }

    func testGapClockDoesNotRunWhenActivationFails() async throws {
        let s = fx.make()
        try await fx.playIntoFirstGap(s)
        s.pause()
        services.activationSucceeds = false
        s.play()
        services.clock += 30
        XCTAssertEqual(s.sessionTime, 10, accuracy: 0.001)
    }

    // MARK: - Session end

    func testSeekToTheEndWhilePlayingFinishes() async throws {
        let s = fx.make()
        try await s.prepare()
        s.play()
        s.seek(to: 1)
        await fx.settle { s.state == .finished }
        XCTAssertEqual(s.state, .finished)
        XCTAssertEqual(s.progressSubject.value, 1)
        XCTAssertEqual(services.deactivations, 1)
    }

    func testSkipForwardPastTheEndFinishes() async throws {
        let s = fx.make(gap: 0)
        try await s.prepare()
        s.play()
        for id in ["a", "b"] {
            await fx.settle { self.fx.engine(for: id)?.isPlaying == true }
            fx.engine(for: id)?.simulateFinish()
        }
        await fx.settle { self.fx.engine(for: "c")?.isPlaying == true }
        fx.engine(for: "c")?.currentTime = 25
        s.skip(by: 15)
        await fx.settle { s.state == .finished }
        XCTAssertEqual(s.state, .finished)
    }

    func testSeekToTheEndWhilePausedFinishesOnPlay() async throws {
        let s = fx.make()
        try await s.prepare()
        s.play()
        s.pause()
        s.seek(to: 1)
        XCTAssertEqual(s.state, .paused)
        XCTAssertEqual(s.progressSubject.value, 1, accuracy: 0.001)
        s.play()
        await fx.settle { s.state == .finished }
        XCTAssertEqual(s.state, .finished)
    }

    func testSeekPastTheRealEndOfAnUnloadedLastChunkFinishes() async throws {
        // c's metadata says 30s, its audio is 25s: session 137s is past its audio.
        let s = fx.make(measured: ["c": 25])
        try await s.prepare()
        s.play()
        s.seek(to: 137.0 / 140.0)
        await fx.wait { if case .gap = s.cursor { return true } else { return false } }
        // c measured 25s: its audio ends at 135s, so 137s is 2s into the 5s of silence after it.
        guard case let .gap(index, clock) = s.cursor else { return XCTFail("expected gap, got \(s.cursor)") }
        XCTAssertEqual(index, 2, "the silence after c, not c's audio at its very end")
        XCTAssertEqual(clock.length, 5, accuracy: 0.001)
        XCTAssertEqual(s.sessionTime, 137, accuracy: 0.05)
        XCTAssertFalse(fx.engine(for: "c")?.isPlaying ?? false)
    }

    // MARK: - Trailing silence

    func testSingleChunkSessionPlaysTrailingSilenceBeforeFinishing() async throws {
        let s = fx.make(chunks: [("a", 10)], gap: 0, trailingSilence: 20)
        XCTAssertEqual(s.duration, 30, accuracy: 0.001)
        try await s.prepare()
        s.play()
        fx.engine(for: "a")?.simulateFinish()
        XCTAssertEqual(s.state, .playing)
        guard case .gap(0, _) = s.cursor else { return XCTFail("expected the trailing gap, got \(s.cursor)") }
        fx.advanceClock(20, endingGapOf: s)
        XCTAssertEqual(s.state, .finished)
    }

    // MARK: - Preload retries

    func testAChunkWhoseOnePreloadFailedIsPreloadedAgainLater() async throws {
        fx.failuresLeft["b"] = 1
        let s = fx.make()
        try await fx.playIntoFirstGap(s)
        XCTAssertTrue(s.failedPreloads.contains(1))
        fx.advanceClock(40, endingGapOf: s)
        await fx.settle { self.fx.engine(for: "b")?.isPlaying == true }
        XCTAssertFalse(s.failedPreloads.contains(1), "the successful load clears the failure")
        s.seek(to: 5.0 / 140.0)
        await fx.settle { s.cursor == .chunk(0) && s.preloaded?.index == 1 }
        XCTAssertEqual(s.preloaded?.index, 1)
    }

    // MARK: - Decode retry position

    func testDecodeRetryResumesFromTheLastKnownPositionAfterThePlayerReset() async throws {
        let s = fx.make()
        try await s.prepare()
        s.play()
        let first = try XCTUnwrap(fx.engine(for: "a"))
        first.currentTime = 4
        s.publishProgress() // a progress tick
        first.simulateDecodeError() // AVAudioPlayer resets currentTime to 0
        await fx.settle { self.fx.engine(for: "a")?.isPlaying == true }
        let retry = try XCTUnwrap(fx.engine(for: "a"))
        XCTAssertFalse(retry === first)
        XCTAssertEqual(retry.currentTime, 4, accuracy: 0.001)
    }

    func testDecodeRetryIgnoresAPositionFromAnEarlierSeek() async throws {
        let s = fx.make()
        try await s.prepare()
        s.play()
        s.seek(to: 8.0 / 140.0)
        s.seek(to: 2.0 / 140.0)
        let first = try XCTUnwrap(fx.engine(for: "a"))
        first.simulateDecodeError()
        await fx.settle { self.fx.engine(for: "a")?.isPlaying == true }
        XCTAssertEqual(fx.engine(for: "a")?.currentTime ?? -1, 2, accuracy: 0.001)
    }

    // MARK: - Prefetch

    func testStopCancelsTheChunkPrefetch() async throws {
        let s = fx.make()
        try await s.prepare()
        s.play()
        XCTAssertNotNil(s.prefetchTask)
        s.stop()
        XCTAssertNil(s.prefetchTask)
    }
}
