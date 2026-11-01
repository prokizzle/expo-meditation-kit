import AVFoundation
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

    // Review of #1223: an unplug while the bed is still downloading paused no player. The bed then
    // started on the speaker while the meditation stayed paused.
    func testAnUnplugDuringTheDownloadKeepsTheBedPaused() async throws {
        DelayedWavProtocol.body = try Self.silentWav()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [DelayedWavProtocol.self]
        let p = AmbientPlayer(urlSession: URLSession(configuration: config))
        let url = URL(string: "https://ambient.test/bed-\(UUID().uuidString).wav")!
        async let started: Void = p.play(url: url)
        try await Task.sleep(nanoseconds: 100_000_000)
        p.handle(.outputLost)
        try await started
        XCTAssertTrue(p.isPausedBySystem)
        XCTAssertFalse(p.isPlaying)
        p.resumeIfPausedBySystem()
        XCTAssertFalse(p.isPausedBySystem)
        p.stop()
    }

    private static func silentWav() throws -> Data {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("silence-\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: file) }
        let format = AVAudioFormat(standardFormatWithSampleRate: 8000, channels: 1)!
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4000)!
        buffer.frameLength = 4000
        do {
            let out = try AVAudioFile(forWriting: file, settings: format.settings)
            try out.write(from: buffer)
        }
        return try Data(contentsOf: file)
    }
}

/// Serves `body` for any request after a delay, so a test can act while play() awaits the download.
final class DelayedWavProtocol: URLProtocol {
    nonisolated(unsafe) static var body = Data()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.4) { [self] in
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Self.body)
            client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}
}
