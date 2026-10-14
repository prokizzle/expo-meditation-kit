import Foundation
import XCTest
@testable import MeditationAudioKit

/// Builds a ComposedStrategy over mock engines and inert session services.
/// Chunks a=10s, b=20s, c=30s by default.
@MainActor
final class StrategyTestFixture {
    let services = InertSessionServices()
    private(set) var engines: [MockAudioEngine] = []
    /// Remaining load failures per chunk id.
    var failuresLeft: [String: Int] = [:]
    /// Load delay per chunk id, in nanoseconds.
    var loadDelays: [String: UInt64] = [:]

    func chunk(_ id: String, _ order: Int, _ duration: Double) -> Chunk {
        Chunk(
            id: id, meditationId: nil,
            audioUrl: URL(string: "https://example.com/\(id).mp3")!,
            duration: duration, themes: [], order: order, function: .body, subtypeId: nil
        )
    }

    func make(
        chunks: [(String, Double)] = [("a", 10), ("b", 20), ("c", 30)],
        gap: TimeInterval = 40,
        trailingSilence: TimeInterval = 0,
        measured: [String: Double] = [:]
    ) -> ComposedStrategy {
        var durations: [String: Double] = [:]
        for (id, duration) in chunks { durations[id] = duration }
        durations.merge(measured) { $1 }
        return ComposedStrategy(
            chunks: chunks.enumerated().map { chunk($1.0, $0, $1.1) },
            silenceBetweenChunks: gap,
            trailingSilence: trailingSilence,
            title: "Evening Calm",
            services: services.services,
            audioEngineFactory: { [unowned self] in
                let engine = MockAudioEngine()
                engine.onLoadStart = { [unowned self] url in
                    if let delay = self.loadDelays[Self.id(of: url)] {
                        try? await Task.sleep(nanoseconds: delay)
                    }
                }
                engine.onLoad = { [unowned self] url, engine in
                    let id = Self.id(of: url)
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

    /// The live (not stopped) engine for chunk `id`.
    func engine(for id: String) -> MockAudioEngine? {
        engines.last { $0.loadedURL?.lastPathComponent == "\(id).mp3" && !$0.isStopped }
    }

    /// Yields until `condition` holds (or 50 turns pass).
    func settle(until condition: () -> Bool = { false }) async {
        for _ in 0 ..< 50 where !condition() {
            await Task.yield()
        }
    }

    /// Waits in real time for `condition`, for loads with a delay.
    func wait(timeout: TimeInterval = 2, until condition: () -> Bool) async {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition(), Date() < deadline {
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    /// Plays chunk a to its end and returns with the playhead at the start of the first gap.
    func playIntoFirstGap(_ s: ComposedStrategy) async throws {
        try await s.prepare()
        s.play()
        await settle { s.preloaded?.index == 1 || s.failedPreloads.contains(1) }
        engine(for: "a")?.simulateFinish()
    }

    func advanceClock(_ seconds: TimeInterval, endingGapOf s: ComposedStrategy) {
        services.clock += seconds
        s.scheduleGapTimer()
    }

    private static func id(of url: URL) -> String {
        url.deletingPathExtension().lastPathComponent
    }
}
