import XCTest
@testable import MeditationAudioKit

/// Session-relative positions across chunks and silence gaps.
/// Chunks 10s, 20s, 30s with a 40s gap: chunk 0 = [0,10), gap 0 = [10,50), chunk 1 = [50,70),
/// gap 1 = [70,110), chunk 2 = [110,140).
final class SessionTimelineTests: XCTestCase {

    private func timeline(gap: TimeInterval = 40) -> SessionTimeline {
        SessionTimeline(metadataDurations: [10, 20, 30], gap: gap)
    }

    func testTotalSumsChunksAndGaps() {
        XCTAssertEqual(timeline().total, 140, accuracy: 0.001)
    }

    func testEmptyTimelineHasZeroTotal() {
        let t = SessionTimeline(metadataDurations: [], gap: 5)
        XCTAssertEqual(t.total, 0)
        XCTAssertEqual(t.segment(at: 3), .chunk(index: 0, offset: 0))
    }

    func testSegmentInsideChunk() {
        XCTAssertEqual(timeline().segment(at: 5), .chunk(index: 0, offset: 5))
        XCTAssertEqual(timeline().segment(at: 60), .chunk(index: 1, offset: 10))
    }

    func testSegmentInsideGapIsGapNotNextChunk() {
        XCTAssertEqual(timeline().segment(at: 30), .gap(afterChunk: 0, elapsed: 20))
    }

    func testSegmentAtNextSlotStartIsNextChunk() {
        XCTAssertEqual(timeline().segment(at: 50), .chunk(index: 1, offset: 0))
    }

    func testSegmentPastEndClampsToTheEmptyTailAfterTheLastChunk() {
        // The end of the session is the (here empty) silence after the last chunk, never a
        // position at the very end of its audio, which AVAudioPlayer may never report finishing.
        XCTAssertEqual(timeline().segment(at: 9_999), .gap(afterChunk: 2, elapsed: 0))
        XCTAssertEqual(timeline().segment(at: 140), .gap(afterChunk: 2, elapsed: 0))
        XCTAssertEqual(timeline().segment(at: -4), .chunk(index: 0, offset: 0))
    }

    func testTrailingSilencePadsASingleChunkSession() {
        let t = SessionTimeline(metadataDurations: [10], gap: 0, trailingSilence: 20)
        XCTAssertEqual(t.total, 30, accuracy: 0.001)
        XCTAssertEqual(t.silenceAfter(0), 20, accuracy: 0.001)
        XCTAssertEqual(t.segment(at: 5), .chunk(index: 0, offset: 5))
        XCTAssertEqual(t.segment(at: 15), .gap(afterChunk: 0, elapsed: 5))
        XCTAssertEqual(t.time(of: .gap(afterChunk: 0, elapsed: 5)), 15, accuracy: 0.001)
        XCTAssertEqual(t.fraction(at: 15), 0.5, accuracy: 0.001)
    }

    func testShorterMeasuredLastChunkLeavesSilenceUntilTheFixedTotal() {
        var t = timeline()
        t.recordMeasured(2, duration: 28)
        XCTAssertEqual(t.total, 140, accuracy: 0.001)
        XCTAssertEqual(t.silenceAfter(2), 2, accuracy: 0.001)
        XCTAssertEqual(t.segment(at: 139), .gap(afterChunk: 2, elapsed: 1))
    }

    func testTimeOfSegmentRoundTrips() {
        let t = timeline()
        for time in [0.0, 5, 10, 30, 49.5, 50, 69, 70, 100, 110, 139] {
            XCTAssertEqual(t.time(of: t.segment(at: time)), time, accuracy: 0.001, "time \(time)")
        }
    }

    func testBackFifteenFromNextChunkStartLandsInsideGap() {
        let t = timeline()
        XCTAssertEqual(t.segment(at: 50 - 15), .gap(afterChunk: 0, elapsed: 25))
    }

    func testBackFifteenAcrossShortGapReachesPreviousChunk() {
        let t = timeline(gap: 5) // chunk 0 [0,10), gap [10,15), chunk 1 [15,35)
        XCTAssertEqual(t.segment(at: 16 - 15), .chunk(index: 0, offset: 1))
    }

    func testForwardFifteenInsideLongGapStaysInGap() {
        let t = timeline()
        XCTAssertEqual(t.segment(at: 12 + 15), .gap(afterChunk: 0, elapsed: 17))
    }

    func testShorterMeasuredAudioPadsTheGapAndKeepsTheTotal() {
        var t = timeline()
        t.recordMeasured(0, duration: 9)
        XCTAssertEqual(t.total, 140, accuracy: 0.001)
        XCTAssertEqual(t.silenceAfter(0), 41, accuracy: 0.001)
        XCTAssertEqual(t.segment(at: 9.5), .gap(afterChunk: 0, elapsed: 0.5))
        // End of the audio and start of the gap are the same session time: no jump.
        XCTAssertEqual(t.time(of: .chunk(index: 0, offset: 9)), t.time(of: .gap(afterChunk: 0, elapsed: 0)), accuracy: 0.001)
    }

    func testLongerMeasuredAudioEatsTheGapAndKeepsTheTotal() {
        var t = timeline()
        t.recordMeasured(0, duration: 12)
        XCTAssertEqual(t.total, 140, accuracy: 0.001)
        XCTAssertEqual(t.silenceAfter(0), 38, accuracy: 0.001)
        XCTAssertEqual(t.segment(at: 11), .chunk(index: 0, offset: 11))
    }

    func testAudioOverrunningItsWholeRegionNeverPassesTheNextSlot() {
        var t = timeline(gap: 0)
        t.recordMeasured(0, duration: 15)
        XCTAssertEqual(t.silenceAfter(0), 0)
        XCTAssertEqual(t.time(of: .chunk(index: 0, offset: 14)), 10, accuracy: 0.001)
    }

    func testMeasuredDurationReplacesOnlyMissingMetadata() {
        var t = SessionTimeline(metadataDurations: [10, 0], gap: 5)
        XCTAssertFalse(t.recordMeasured(0, duration: 11))
        XCTAssertTrue(t.recordMeasured(1, duration: 20))
        XCTAssertEqual(t.total, 35, accuracy: 0.001)
    }

    func testRecordMeasuredIgnoresInvalidInput() {
        var t = timeline()
        XCTAssertFalse(t.recordMeasured(7, duration: 3))
        XCTAssertFalse(t.recordMeasured(0, duration: 0))
        XCTAssertEqual(t.audioLength(0), 10)
    }

    func testNoSilenceAfterLastChunk() {
        XCTAssertEqual(timeline().silenceAfter(2), 0)
    }

    func testFractionIsTimeOverTotal() {
        XCTAssertEqual(timeline().fraction(at: 70), 0.5, accuracy: 0.001)
        XCTAssertEqual(SessionTimeline(metadataDurations: [], gap: 0).fraction(at: 3), 0)
    }
}

final class GapClockTests: XCTestCase {

    func testStartsPausedAtGivenElapsed() {
        let clock = GapClock(length: 30, elapsed: 4)
        XCTAssertFalse(clock.isRunning)
        XCTAssertEqual(clock.elapsed(at: 100), 4)
    }

    func testAdvancesOnlyWhileRunning() {
        var clock = GapClock(length: 30)
        clock.resume(at: 100)
        XCTAssertEqual(clock.elapsed(at: 105), 5, accuracy: 0.001)
        clock.pause(at: 105)
        XCTAssertEqual(clock.elapsed(at: 500), 5, accuracy: 0.001)
        clock.resume(at: 500)
        XCTAssertEqual(clock.elapsed(at: 502), 7, accuracy: 0.001)
    }

    func testResumeTwiceDoesNotRestartTheRun() {
        var clock = GapClock(length: 30)
        clock.resume(at: 100)
        clock.resume(at: 104)
        XCTAssertEqual(clock.elapsed(at: 106), 6, accuracy: 0.001)
    }

    func testClampsAtLengthAndReportsCompletion() {
        var clock = GapClock(length: 10)
        clock.resume(at: 0)
        XCTAssertFalse(clock.isComplete(at: 9))
        XCTAssertEqual(clock.remaining(at: 9), 1, accuracy: 0.001)
        XCTAssertTrue(clock.isComplete(at: 12))
        XCTAssertEqual(clock.elapsed(at: 12), 10)
        XCTAssertEqual(clock.remaining(at: 12), 0)
    }

    func testNegativeInputsClampToZero() {
        let clock = GapClock(length: -3, elapsed: -1)
        XCTAssertEqual(clock.length, 0)
        XCTAssertEqual(clock.elapsed(at: 0), 0)
        XCTAssertTrue(clock.isComplete(at: 0))
    }
}
