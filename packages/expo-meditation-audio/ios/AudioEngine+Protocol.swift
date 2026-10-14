//
//  AudioEngine+Protocol.swift
//  FeelingMindful
//
//  AudioEngine protocol and error types.
//

import Foundation

// MARK: - AudioEngine Protocol

/// Low-level audio playback engine.
///
/// Abstracts the audio playback implementation details, allowing
/// for different backends (AVAudioPlayer, AVPlayer, etc.) to be
/// used interchangeably by playback strategies.
protocol AudioEngine: AnyObject {
    // MARK: - State Properties

    /// Whether audio is currently playing.
    var isPlaying: Bool { get }

    /// Current playback position in seconds.
    var currentTime: TimeInterval { get }

    /// Total duration of the loaded audio in seconds.
    var duration: TimeInterval { get }

    // MARK: - Callbacks

    /// Called when the loaded audio plays to its end.
    var onPlaybackFinished: (() -> Void)? { get set }

    /// Called when the audio cannot be decoded mid-playback.
    var onPlaybackError: ((Error) -> Void)? { get set }

    // MARK: - Lifecycle Methods

    /// Loads audio from the specified URL.
    ///
    /// Supports both local file URLs and remote URLs. Never touches the audio session, remote
    /// commands or Now Playing: ComposedStrategy owns those for the whole session.
    ///
    /// - Parameter url: The URL of the audio file to load.
    /// - Throws: An error if the audio cannot be loaded.
    func load(url: URL) async throws

    /// Starts or resumes audio playback.
    func play()

    /// Pauses audio playback at the current position.
    func pause()

    /// Seeks to the specified time position.
    ///
    /// - Parameter time: The target position in seconds.
    func seek(to time: TimeInterval)

    /// Sets the volume immediately.
    func setVolume(_ volume: Float)

    /// Fades the volume to `volume` over `duration` seconds.
    func fadeVolume(to volume: Float, duration: TimeInterval)

    /// Stops playback and releases resources, including the decrypted temp file.
    func stop()
}

// MARK: - AudioEngineError

/// Errors that can occur during audio engine operations.
enum AudioEngineError: LocalizedError {
    /// Failed to configure the audio session.
    case audioSessionFailed(Error)

    /// Failed to download audio from remote URL.
    case downloadFailed(Error)

    /// Failed to read audio file from local storage.
    case fileReadFailed(Error)

    /// Failed to initialize the audio player.
    case playerInitFailed(Error)

    /// The audio could not be decoded during playback.
    case decodeFailed(Error?)

    /// The audio URL is invalid.
    case invalidURL

    var errorDescription: String? {
        switch self {
        case let .audioSessionFailed(error):
            return "Audio session error: \(error.localizedDescription)"
        case let .downloadFailed(error):
            return "Download failed: \(error.localizedDescription)"
        case let .fileReadFailed(error):
            return "File read error: \(error.localizedDescription)"
        case let .playerInitFailed(error):
            return "Player initialization failed: \(error.localizedDescription)"
        case let .decodeFailed(error):
            return "Audio decode failed: \(error?.localizedDescription ?? "unknown error")"
        case .invalidURL:
            return "Invalid audio URL"
        }
    }
}
