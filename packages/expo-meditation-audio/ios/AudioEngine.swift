//
//  AudioEngine.swift
//  FeelingMindful
//
//  Per-chunk audio playback engine.
//

import AVFoundation
import Foundation
import os

// MARK: - AVAudioEngineImpl

/// AVAudioPlayer-based implementation of AudioEngine: plays one chunk.
///
/// Remote chunks go through `EncryptedAudioCache` and play from a decrypted temp file that is
/// removed on stop, on a failed load, on the next load and in deinit (BOI-26). The engine owns nothing session-wide: the audio session, interruptions,
/// remote commands and Now Playing belong to ComposedStrategy, which keeps them steady across
/// chunk transitions and silence gaps.
final class AVAudioEngineImpl: NSObject, AudioEngine {
    // MARK: - Properties

    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "AudioEngine")

    private var player: AVAudioPlayer?

    /// The decrypted file this engine plays, deleted when it is replaced or released (BOI-26).
    private let tempFile = TempFileSlot()

    // MARK: - AudioEngine Properties

    var isPlaying: Bool {
        player?.isPlaying ?? false
    }

    var currentTime: TimeInterval {
        player?.currentTime ?? 0
    }

    var duration: TimeInterval {
        player?.duration ?? 0
    }

    // MARK: - Callbacks

    var onPlaybackFinished: (() -> Void)?
    var onPlaybackError: ((Error) -> Void)?

    deinit {
        releasePlayer()
        tempFile.release()
    }

    // MARK: - AudioEngine Methods

    func load(url: URL) async throws {
        // A repeated load replaces what the engine held: the old player stops and its decrypted
        // file goes before the next one is made (BOI-26).
        releasePlayer()
        tempFile.release()
        let localURL = try await resolveLocalURL(for: url)
        do {
            try initializePlayer(localURL: localURL)
        } catch {
            tempFile.release()
            // A cached file that will not open as audio would fail every later load of the
            // same object; drop it so the next attempt downloads again (SAT-128).
            if !url.isFileURL {
                await EncryptedAudioCache.shared.invalidate(url)
            }
            throw error
        }
    }

    func play() {
        player?.play()
    }

    func pause() {
        player?.pause()
    }

    func seek(to time: TimeInterval) {
        guard let player else { return }
        player.currentTime = max(0, min(time, player.duration))
    }

    func setVolume(_ volume: Float) {
        player?.volume = volume
    }

    func fadeVolume(to volume: Float, duration: TimeInterval) {
        player?.setVolume(volume, fadeDuration: duration)
    }

    func stop() {
        releasePlayer()
        // Remove the decrypted temp file at once (content protection).
        tempFile.release()
    }

    // MARK: - Private

    private func resolveLocalURL(for url: URL) async throws -> URL {
        guard !url.isFileURL else { return url }
        do {
            let localURL = try await EncryptedAudioCache.shared.getPlayableURL(for: url)
            tempFile.replace(with: localURL)
            return localURL
        } catch {
            throw AudioEngineError.downloadFailed(error)
        }
    }

    private func initializePlayer(localURL: URL) throws {
        do {
            let newPlayer = try AVAudioPlayer(contentsOf: localURL)
            newPlayer.delegate = self
            newPlayer.prepareToPlay()
            player = newPlayer
        } catch {
            throw AudioEngineError.playerInitFailed(error)
        }
    }

    private func releasePlayer() {
        player?.delegate = nil
        player?.stop()
        player = nil
    }
}

// MARK: - AVAudioPlayerDelegate

extension AVAudioEngineImpl: AVAudioPlayerDelegate {
    /// `successfully` is false when playback stopped because the audio could not be decoded.
    func audioPlayerDidFinishPlaying(_: AVAudioPlayer, successfully: Bool) {
        if successfully {
            onPlaybackFinished?()
        } else {
            onPlaybackError?(AudioEngineError.decodeFailed(nil))
        }
    }

    func audioPlayerDecodeErrorDidOccur(_: AVAudioPlayer, error: Error?) {
        Self.logger.error("Decode error: \(error?.localizedDescription ?? "unknown", privacy: .public)")
        onPlaybackError?(AudioEngineError.decodeFailed(error))
    }
}
