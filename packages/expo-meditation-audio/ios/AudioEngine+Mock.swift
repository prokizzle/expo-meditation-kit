//
//  AudioEngine+Mock.swift
//  FeelingMindful
//
//  Mock audio engine and inert session services for testing and previews.
//

import Foundation

#if DEBUG

    /// Mock audio engine for testing and previews.
    ///
    /// Simulates audio playback without actual audio output.
    final class MockAudioEngine: AudioEngine {
        // MARK: - Mocked State

        var isPlaying: Bool = false
        var currentTime: TimeInterval = 0
        var duration: TimeInterval = 300 // Default 5 minutes
        var volume: Float = 1
        var onPlaybackFinished: (() -> Void)?
        var onPlaybackError: ((Error) -> Void)?

        // MARK: - Test Control

        var shouldFailOnLoad = false
        var loadDelay: UInt64 = 0
        private(set) var loadedURL: URL?
        private(set) var isStopped = false

        // MARK: - AudioEngine Methods

        func load(url: URL) async throws {
            await onLoadStart?(url)
            if loadDelay > 0 {
                try? await Task.sleep(nanoseconds: loadDelay)
            }

            if shouldFailOnLoad {
                throw AudioEngineError.downloadFailed(
                    NSError(domain: "MockError", code: -1, userInfo: nil)
                )
            }
            try onLoad?(url, self)
            loadedURL = url
        }

        /// Runs during load: tests set a per-chunk duration or throw to fail that load.
        var onLoad: ((URL, MockAudioEngine) throws -> Void)?

        /// Runs first in load: tests delay one chunk's load.
        var onLoadStart: ((URL) async -> Void)?

        func play() {
            isPlaying = true
        }

        func pause() {
            isPlaying = false
        }

        func seek(to time: TimeInterval) {
            currentTime = max(0, min(time, duration))
        }

        func setVolume(_ volume: Float) {
            self.volume = volume
        }

        func fadeVolume(to volume: Float, duration _: TimeInterval) {
            self.volume = volume
        }

        func stop() {
            isPlaying = false
            isStopped = true
            currentTime = 0
        }

        /// Simulates playback completion.
        func simulateFinish() {
            isPlaying = false
            currentTime = duration
            onPlaybackFinished?()
        }

        /// Simulates a mid-playback decode failure. Like AVAudioPlayer, which reports it through
        /// audioPlayerDidFinishPlaying(successfully: false), the position is reset to 0.
        func simulateDecodeError() {
            isPlaying = false
            currentTime = 0
            onPlaybackError?(AudioEngineError.decodeFailed(nil))
        }
    }

    /// Records what the strategy asks of the session services, without AVFoundation.
    @MainActor
    final class InertSessionServices: AudioSessionControlling, NowPlayingPublishing,
        RemoteCommandRouting, KeepAlivePlaying
    {
        var onEvent: ((AudioSessionEvent) -> Void)?
        var clock: TimeInterval = 1000
        /// False makes activate() fail, as during a phone call.
        var activationSucceeds = true
        private(set) var activations = 0
        private(set) var deactivations = 0
        private(set) var configurations = 0
        private(set) var nowPlayingBegins = 0
        private(set) var lastNowPlaying: (elapsed: TimeInterval, duration: TimeInterval, rate: Double)?
        private(set) var nowPlayingEnded = false
        private(set) var registrations = 0
        private(set) var handlers: RemoteCommandHandlers?
        private(set) var skipInterval: TimeInterval = 0
        private(set) var keepAliveRunning = false
        private(set) var prefetched: [URL] = []

        func configure() { configurations += 1 }
        func activate() -> Bool {
            guard activationSucceeds else { return false }
            activations += 1
            return true
        }
        func deactivate() { deactivations += 1 }

        func begin(title _: String, artist _: String, artworkURL _: URL?) {
            nowPlayingBegins += 1
            nowPlayingEnded = false
        }

        func update(elapsed: TimeInterval, duration: TimeInterval, rate: Double) {
            lastNowPlaying = (elapsed, duration, rate)
        }

        func end() { nowPlayingEnded = true }

        func register(skipInterval: TimeInterval, handlers: RemoteCommandHandlers) {
            registrations += 1
            self.skipInterval = skipInterval
            self.handlers = handlers
        }

        func unregister() { handlers = nil }

        func start() { keepAliveRunning = true }
        func stop() { keepAliveRunning = false }

        var services: PlaybackSessionServices {
            PlaybackSessionServices(
                audioSession: self,
                nowPlaying: self,
                remoteCommands: self,
                keepAlive: self,
                prefetch: { [weak self] url in await MainActor.run { self?.prefetched.append(url) } },
                now: { [weak self] in MainActor.assumeIsolated { self?.clock ?? 0 } }
            )
        }
    }

#endif
