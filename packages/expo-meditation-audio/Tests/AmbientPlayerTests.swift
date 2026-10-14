import XCTest
@testable import MeditationAudioKit

@MainActor
final class AmbientPlayerTests: XCTestCase {

    func testInitialVolumeIsQuarter() {
        let p = AmbientPlayer()
        XCTAssertEqual(p.volume, 0.25, accuracy: 0.001)
    }

    func testVolumeSetterPersists() {
        let p = AmbientPlayer()
        p.volume = 0.5
        XCTAssertEqual(p.volume, 0.5, accuracy: 0.001)
        p.volume = 0.0
        XCTAssertEqual(p.volume, 0.0, accuracy: 0.001)
        p.volume = 1.0
        XCTAssertEqual(p.volume, 1.0, accuracy: 0.001)
    }

    func testPlayWithMissingFileURLThrows() async {
        // play() surfaces AVAudioPlayer init failures so startAmbient rejects instead of the
        // JS layer reporting ambient as on while nothing plays.
        let p = AmbientPlayer()
        let bogus = URL(fileURLWithPath: "/tmp/nonexistent-\(UUID().uuidString).mp3")
        do {
            try await p.play(url: bogus)
            XCTFail("Expected play(url:) to throw for a missing file")
        } catch {
            // Expected.
        }
        XCTAssertEqual(p.volume, 0.25, accuracy: 0.001)
    }

    func testPauseAndResumeWithoutActivePlayerAreNoops() {
        let p = AmbientPlayer()
        p.pause()
        p.resume()
        p.stop()
        // No crash = pass.
        XCTAssertEqual(p.volume, 0.25, accuracy: 0.001)
    }

    // MARK: - Audio session events

    func testOutputLossAndInterruptionPauseTheBed() {
        let p = AmbientPlayer()
        p.handle(.outputLost)
        XCTAssertTrue(p.isPausedBySystem)
        let q = AmbientPlayer()
        q.handle(.interruptionBegan)
        XCTAssertTrue(q.isPausedBySystem)
    }

    func testInterruptionEndingWithResumeResumesTheBed() {
        let p = AmbientPlayer()
        p.handle(.interruptionBegan)
        p.handle(.interruptionEnded(shouldResume: true))
        XCTAssertFalse(p.isPausedBySystem)
    }

    func testInterruptionEndingWithoutResumeWaitsForTheMeditation() {
        let p = AmbientPlayer()
        p.handle(.interruptionBegan)
        p.handle(.interruptionEnded(shouldResume: false))
        XCTAssertTrue(p.isPausedBySystem)
        p.resumeIfPausedBySystem()
        XCTAssertFalse(p.isPausedBySystem)
    }

    func testResumeAfterOutputLossWaitsForTheMeditation() {
        let p = AmbientPlayer()
        p.handle(.outputLost)
        p.handle(.interruptionEnded(shouldResume: true))
        XCTAssertTrue(p.isPausedBySystem, "an unplugged headset never resumes on its own")
        p.resumeIfPausedBySystem()
        XCTAssertFalse(p.isPausedBySystem)
    }

    func testStopClearsTheSystemPause() {
        let p = AmbientPlayer()
        p.handle(.outputLost)
        p.stop()
        XCTAssertFalse(p.isPausedBySystem)
    }
}
