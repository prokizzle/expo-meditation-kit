//
//  AmbientPlayer.swift
//  MeditationSDK
//
//  Loops a background ambient sound beneath voice meditation content.
//  Downloads sounds from Firebase Storage and caches locally.
//

import AVFoundation
import os

@MainActor
final class AmbientPlayer {
    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "AmbientPlayer")

    private var player: AVAudioPlayer?
    /// The current system pause came from a lost output, which never resumes on its own.
    private var pausedForLostOutput = false
    private let urlSession: URLSession

    /// True after the system paused the bed (output lost, interruption) until something resumes
    /// it. User pauses of the meditation never pause the bed, so only system pauses are tracked.
    private(set) var isPausedBySystem = false

    /// Whether the bed is audible right now.
    var isPlaying: Bool { player?.isPlaying ?? false }

    /// Volume for ambient audio (0.0–1.0).
    var volume: Float = 0.25 {
        didSet { player?.volume = volume }
    }

    init(urlSession: URLSession = .shared) {
        self.urlSession = urlSession
    }

    deinit {
        player?.stop()
        player?.delegate = nil
        player = nil
    }

    /// Starts looping an ambient sound from a remote URL.
    /// Downloads and caches the file on first play.
    ///
    /// Throws when the download or player fails, so the module rejects `startAmbient` and the
    /// JS layer does not report ambient as on while nothing is playing.
    func play(url: URL) async throws {
        // A new bed starts with no system pause; one that arrives during the download still holds it.
        clearSystemPause()
        do {
            let localURL = try await cachedFile(for: url)
            // Stop any previous player before swapping in a new one — without this,
            // overlapping startAmbient calls leave the old loop audible until ARC
            // releases it.
            player?.stop()
            player?.delegate = nil
            player = nil
            let newPlayer = try AVAudioPlayer(contentsOf: localURL)
            newPlayer.numberOfLoops = -1
            let currentVolume = volume
            newPlayer.volume = currentVolume
            if !isPausedBySystem { newPlayer.play() }
            player = newPlayer
            Self.logger.debug("Ambient playing at volume \(currentVolume)")
        } catch let playerError {
            Self.logger.error("Failed to start ambient: \(playerError.localizedDescription)")
            // Invalidate cache in case file is corrupt
            invalidateCache(for: url)
            throw playerError
        }
    }

    func stop() {
        clearSystemPause()
        // Capture the player being faded. Its cleanup must not touch a newer player
        // that play() starts within the fade second (now that the instance is reused).
        guard let fading = player else { return }
        fading.setVolume(0, fadeDuration: 1.0)
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(1))
            fading.stop()
            if self?.player === fading {
                self?.player = nil
            }
        }
    }

    func pause() {
        player?.pause()
    }

    func resume() {
        player?.play()
    }

    // MARK: - Audio session events

    /// Follows the shared audio session like the meditation does. AVAudioPlayer does not pause
    /// itself when headphones are unplugged, so without this the bed would move to the speaker
    /// while the meditation pauses. An interruption that ends with shouldResume resumes it; an
    /// unplugged output waits for the meditation to play again (`resumeIfPausedBySystem`).
    func handle(_ event: AudioSessionEvent) {
        switch event {
        case .interruptionBegan:
            pauseBySystem(lostOutput: false)
        case .outputLost:
            pauseBySystem(lostOutput: true)
        case let .interruptionEnded(shouldResume):
            if shouldResume, !pausedForLostOutput { resumeIfPausedBySystem() }
        }
    }

    /// Resumes a bed the system paused. Called when the meditation starts playing again.
    func resumeIfPausedBySystem() {
        guard isPausedBySystem else { return }
        clearSystemPause()
        resume()
    }

    private func pauseBySystem(lostOutput: Bool) {
        pause()
        // A lost output sticks through an interruption that follows it.
        pausedForLostOutput = (isPausedBySystem && pausedForLostOutput) || lostOutput
        isPausedBySystem = true
    }

    private func clearSystemPause() {
        isPausedBySystem = false
        pausedForLostOutput = false
    }

    // MARK: - Cache

    private func cachedFile(for url: URL) async throws -> URL {
        // expo-asset and other RN bundlers hand us local file:// URLs. Calling
        // URLSession.download(from:) on a file URL fails; return the local URL
        // directly so AVAudioPlayer can play the bundled resource straight from
        // disk. The download/cache path remains for true http(s)://.
        if url.isFileURL {
            return url
        }

        let cached = Self.cacheURL(for: url)
        let filename = cached.lastPathComponent
        try FileManager.default.createDirectory(
            at: cached.deletingLastPathComponent(), withIntermediateDirectories: true
        )

        if FileManager.default.fileExists(atPath: cached.path) {
            return cached
        }

        let (tempURL, response) = try await urlSession.download(from: url)
        do {
            try AudioCacheKey.validateDownload(response: response)
        } catch {
            try? FileManager.default.removeItem(at: tempURL)
            throw error
        }

        // replaceItemAt replaces an existing item; it is not a move into an empty
        // destination. First use has no cached file, so move there, and keep
        // replaceItemAt for the case where a concurrent download already wrote one.
        do {
            if FileManager.default.fileExists(atPath: cached.path) {
                _ = try FileManager.default.replaceItemAt(cached, withItemAt: tempURL)
            } else {
                try FileManager.default.moveItem(at: tempURL, to: cached)
            }
            Self.logger.debug("Cached ambient: \(filename)")
            return cached
        } catch {
            // If replacement fails and the file already exists, use the existing one
            if FileManager.default.fileExists(atPath: cached.path) {
                try? FileManager.default.removeItem(at: tempURL)
                return cached
            }
            // Otherwise, rethrow the error
            throw error
        }
    }

    /// Cache location for a remote ambient asset, keyed by `AudioCacheKey`: a SHA-256 of the
    /// full URL, minus the token of a Supabase signed URL.
    ///
    /// Keying by basename made distinct assets such as `/rain.mp3` and `/river/rain.mp3`
    /// share one file, so the second meditation played whichever was cached first. This
    /// matches the Android AmbientPlayer, which uses the same key.
    private static func cacheURL(for url: URL) -> URL {
        let cacheDir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("ambient", isDirectory: true)
        let key = AudioCacheKey.key(for: url)
        let ext = url.pathExtension.isEmpty ? "mp3" : url.pathExtension
        return cacheDir.appendingPathComponent(key).appendingPathExtension(ext)
    }

    private func invalidateCache(for url: URL) {
        let cached = Self.cacheURL(for: url)
        let filename = cached.lastPathComponent
        try? FileManager.default.removeItem(at: cached)
        Self.logger.debug("Invalidated ambient cache: \(filename)")
    }
}
