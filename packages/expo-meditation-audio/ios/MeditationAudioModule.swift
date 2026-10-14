import AVFoundation
import Combine
import ExpoModulesCore
import Foundation
import os

enum MeditationAudioError: Error, LocalizedError {
    case invalidChunkURL(index: Int, raw: String)
    case strategyMissing

    var errorDescription: String? {
        switch self {
        case let .invalidChunkURL(index, raw):
            return "Chunk[\(index)] has invalid URL: '\(raw)'"
        case .strategyMissing:
            return "ComposedStrategy was unexpectedly nil — internal invariant broken"
        }
    }
}

struct ChunkSpec: ExpoModulesCore.Record {
    @Field var id: String = ""
    @Field var url: String = ""
    @Field var durationMs: Double = 0
    @Field var function: String = "body"
}

struct SessionMetadata: ExpoModulesCore.Record {
    @Field var title: String = ""
    @Field var artist: String = ""
    @Field var writeHealthKit: Bool = true
    /// The session cover (https or file URL) for Now Playing; absent shows the app icon.
    @Field var artworkUrl: String?
    /// True when JS re-prepares the loaded session after a failure: keep its start.
    @Field var resume: Bool = false
    /// The app's clientSessionId, stamped on the mindful sample as its sync identifier.
    @Field var sessionId: String?
}

public final class MeditationAudioModule: Module {
    @MainActor private var strategy: ComposedStrategy?
    @MainActor private var cancellables = Set<AnyCancellable>()
    @MainActor private var sessionWriteHealthKit = true
    @MainActor private var sessionStartDate: Date?
    @MainActor private var sessionId: String?
    /// The chunk ids of the session last prepared. A prepare JS marks `resume` for the same chunks
    /// is the re-signed recovery of that session, which keeps its start.
    @MainActor private var preparedChunkIds: [String] = []
    @MainActor private var ambient: AmbientPlayer?
    /// Bumped by every startAmbient and stopAmbient, so a stale fade-out release is skipped.
    @MainActor private var ambientGeneration = 0
    @MainActor private let healthKit = HealthKitWriter()
    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "Module")

    // swiftlint:disable function_body_length
    public func definition() -> ModuleDefinition {
        Name("MeditationAudio")
        Events("progress", "state", "finished")

        // A JS reload or an OTA restart tears the module down without stop(): end the session
        // here, or the shared audio session, Now Playing and the remote commands outlive it.
        OnDestroy {
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self.teardownForDestroy() }
            }
        }

        AsyncFunction("prepare") { (chunks: [ChunkSpec], targetDurationMs: Double, metadata: SessionMetadata) in
            try await self.handlePrepare(chunks: chunks, targetDurationMs: targetDurationMs, metadata: metadata)
        }

        AsyncFunction("play") {
            await MainActor.run { self.strategy?.play() }
        }

        Function("pause") {
            let run = {
                MainActor.assumeIsolated { self.strategy?.pause() }
            }
            if Thread.isMainThread {
                run()
            } else {
                DispatchQueue.main.sync(execute: run)
            }
        }

        AsyncFunction("stop") {
            await MainActor.run {
                Self.logger.debug("stop writeHealthKit=\(self.sessionWriteHealthKit)")
                self.strategy?.stop()
            }
        }

        // Seek to a fraction of the full composed session (0..1). Clamping
        // and chunk-resolution live inside ComposedStrategy.
        Function("seek") { (progress: Double) in
            let run = { MainActor.assumeIsolated { self.strategy?.seek(to: progress) } }
            if Thread.isMainThread { run() } else { DispatchQueue.main.sync(execute: run) }
        }

        // Request HealthKit permission to write mindful sessions. iOS only
        // shows the system sheet the first time per install; subsequent
        // calls just return the cached status.
        AsyncFunction("requestHealthKitAuthorization") { () -> Bool in
            let healthKit = await MainActor.run { self.healthKit }
            return await healthKit.requestAuthorization()
        }

        // Ambient soundscape: loops a nature sound (rain / river / etc.) under
        // the meditation chunks. Solves the silence-bridging gap (continuous
        // audio under the chunks keeps iOS scheduling the app during
        // background; chunk silences no longer suspend the process) AND
        // adds an aesthetic bed beneath the spoken content.
        AsyncFunction("startAmbient") { (urlString: String, volume: Double) in
            try await self.handleStartAmbient(urlString: urlString, volume: volume)
        }

        AsyncFunction("stopAmbient") {
            await MainActor.run {
                // Keep the AmbientPlayer alive: stop() fades over 1 s and releases its
                // own AVAudioPlayer afterwards. Dropping the reference here ran deinit
                // at once, which cut the sound off with no fade. handleStartAmbient
                // reuses the instance.
                self.ambient?.stop()
                self.releaseAmbientSessionAfterFade()
            }
        }

        Function("setAmbientVolume") { (volume: Double) in
            let run = { MainActor.assumeIsolated { self.ambient?.volume = Float(volume) } }
            if Thread.isMainThread { run() } else { DispatchQueue.main.sync(execute: run) }
        }
    }

    // swiftlint:enable function_body_length

    @MainActor
    private func handleStartAmbient(urlString: String, volume: Double) async throws {
        guard let url = URL(string: urlString) else {
            throw MeditationAudioError.invalidChunkURL(index: -1, raw: urlString)
        }
        // The ambient bed claims the one shared audio session (same .playback / .spokenAudio
        // configuration as the meditation). The session is deactivated only once neither the
        // meditation nor the ambient bed holds it.
        ambientGeneration += 1
        try MeditationAudioSession.shared.activate(for: .ambient)
        if ambient == nil { ambient = AmbientPlayer() }
        // Unplugged headphones and interruptions pause the bed with the meditation.
        MeditationAudioSession.shared.onAmbientEvent = { [weak self] event in
            self?.ambient?.handle(event)
        }
        ambient?.volume = Float(volume)
        do {
            try await ambient?.play(url: url)
        } catch {
            // Nothing is playing: drop the claim so a stopped meditation can release the session.
            MeditationAudioSession.shared.release(.ambient)
            throw error
        }
    }

    /// Releases the ambient claim once AmbientPlayer's 1 s fade has finished, unless ambient was
    /// started again meanwhile.
    @MainActor
    private func releaseAmbientSessionAfterFade() {
        ambientGeneration += 1
        let generation = ambientGeneration
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(1.1))
            guard let self, self.ambientGeneration == generation else { return }
            MeditationAudioSession.shared.release(.ambient)
        }
    }

    @MainActor
    private func handlePrepare(chunks: [ChunkSpec], targetDurationMs: Double, metadata: SessionMetadata) async throws {
        cancellables.removeAll()
        strategy?.stop()
        strategy = nil

        sessionWriteHealthKit = metadata.writeHealthKit
        sessionId = metadata.sessionId
        // A fresh session's HK timer starts on its first playing state (see subscribePublishers).
        // A recovery prepare (JS marks it `resume`, same chunks) keeps the start, so the mindful
        // sample covers the whole session rather than only the part after the recovery.
        let chunkIds = chunks.map(\.id)
        if !MeditationAudioWireFormat.keepsSessionStart(
            resume: metadata.resume,
            chunkIds: chunkIds,
            preparedChunkIds: preparedChunkIds
        ) {
            sessionStartDate = nil
        }
        preparedChunkIds = chunkIds

        let audioDurationsMs = chunks.map(\.durationMs)
        let silenceMs = MeditationAudioWireFormat.computeSilenceMs(
            audioDurationsMs: audioDurationsMs,
            targetDurationMs: targetDurationMs
        )
        // A single chunk has no gap to pad: a chosen session length becomes silence after it.
        let trailingMs = MeditationAudioWireFormat.computeTrailingSilenceMs(
            audioDurationsMs: audioDurationsMs,
            targetDurationMs: targetDurationMs
        )
        let domainChunks = try Self.mapChunks(chunks)

        // The strategy owns session-level Now Playing (title, artist, cover); engines are plain.
        let composed = ComposedStrategy(
            chunks: domainChunks,
            silenceBetweenChunks: silenceMs / 1000,
            trailingSilence: trailingMs / 1000,
            title: metadata.title,
            artist: metadata.artist,
            artworkURL: MeditationAudioWireFormat.artworkURL(metadata.artworkUrl)
        )
        strategy = composed

        subscribePublishers(on: composed)

        try await composed.prepare()
    }

    private static func mapChunks(_ chunks: [ChunkSpec]) throws -> [Chunk] {
        try chunks.enumerated().map { i, spec in
            guard let audioUrl = URL(string: spec.url) else {
                throw MeditationAudioError.invalidChunkURL(index: i, raw: spec.url)
            }
            return Chunk(
                id: spec.id,
                meditationId: nil,
                audioUrl: audioUrl,
                duration: spec.durationMs / 1000,
                themes: [],
                order: i,
                function: Chunk.ChunkFunction(rawValue: spec.function) ?? .body,
                subtypeId: nil
            )
        }
    }

    @MainActor
    private func subscribePublishers(on composed: ComposedStrategy) {
        composed.progressPublisher
            .sink { [weak self] fraction in
                self?.sendEvent("progress", ["fraction": fraction])
            }
            .store(in: &cancellables)

        composed.statePublisher
            .sink { [weak self] newState in
                let payload = MeditationAudioWireFormat.wireState(newState)
                self?.sendEvent("state", payload)
                if case .playing = newState {
                    Task { @MainActor [weak self] in
                        // Start the HK timer the first time we hit a
                        // playing state for this session — pauses and
                        // resumes shouldn't reset it.
                        if self?.sessionStartDate == nil {
                            self?.sessionStartDate = Date()
                        }
                        // A bed the system paused (unplugged headphones) resumes with the meditation.
                        self?.ambient?.resumeIfPausedBySystem()
                    }
                }
                if case .finished = newState {
                    self?.sendEvent("finished", [:])
                    self?.captureFinishedAndScheduleHealthKit()
                }
            }
            .store(in: &cancellables)
    }

    /// Hops to the main actor and captures `sessionStartDate` +
    /// `sessionWriteHealthKit`, then schedules the HK write. Using
    /// `Task { @MainActor in … }` (rather than `MainActor.assumeIsolated`)
    /// is safe regardless of which thread the upstream Combine sink
    /// delivers on — AVAudioPlayer delegate callbacks aren't statically
    /// `@MainActor`-isolated, so assumeIsolated could trap even when
    /// Thread.isMainThread is true.
    private nonisolated func captureFinishedAndScheduleHealthKit() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            let writeFlag = self.sessionWriteHealthKit
            let start = self.sessionStartDate
            self.sessionStartDate = nil
            self.scheduleHealthKitWrite(writeFlag: writeFlag, start: start, syncId: self.sessionId)
        }
    }

    @MainActor
    private func teardownForDestroy() {
        cancellables.removeAll()
        strategy?.stop()
        strategy = nil
        ambientGeneration += 1
        ambient?.stop()
        ambient = nil
        MeditationAudioSession.shared.onAmbientEvent = nil
        MeditationAudioSession.shared.release(.ambient)
    }

    /// When access has not been decided yet, HealthKitWriter keeps this session and writes it
    /// once requestHealthKitAuthorization is granted (the app asks right after a first finish).
    @MainActor
    private func scheduleHealthKitWrite(writeFlag: Bool, start: Date?, syncId: String?) {
        guard writeFlag, let start else { return }
        let end = Date()
        Task { @MainActor [healthKit] in
            _ = await healthKit.writeMindfulSession(start: start, end: end, syncId: syncId)
        }
    }

}
