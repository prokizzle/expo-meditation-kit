//
//  PlaybackSessionServices.swift
//  MeditationSDK
//
//  The session-wide pieces ComposedStrategy owns for a whole meditation: the audio session,
//  Now Playing, remote commands, the silence keep-alive, prefetch and the clock. Per-chunk
//  engines touch none of them. Protocols keep the strategy testable without AVAudioSession.
//

import Foundation

/// What the audio session reports to the strategy that owns it.
enum AudioSessionEvent: Equatable {
    case interruptionBegan
    case interruptionEnded(shouldResume: Bool)
    /// The output went away (headphones unplugged): pause, never resume on its own.
    case outputLost
}

@MainActor
protocol AudioSessionControlling: AnyObject {
    var onEvent: ((AudioSessionEvent) -> Void)? { get set }
    /// Sets the category and mode only. Never takes the session from other apps.
    func configure()
    /// Configures and activates the session for the meditation. Called from play(). Returns
    /// false when the system refused (a phone call, or another app's non-mixable session).
    @discardableResult
    func activate() -> Bool
    /// Releases the meditation's claim, notifying others once nothing else holds it.
    func deactivate()
}

@MainActor
protocol NowPlayingPublishing: AnyObject {
    /// Starts session-level Now Playing. Artwork is resolved once here, not per update.
    func begin(title: String, artist: String, artworkURL: URL?)
    func update(elapsed: TimeInterval, duration: TimeInterval, rate: Double)
    func end()
}

/// Lock screen, Control Center and headphone commands, routed through the strategy.
struct RemoteCommandHandlers {
    var play: () -> Bool
    var pause: () -> Bool
    var togglePlayPause: () -> Bool
    /// Positive seconds skip forward, negative skip back, session-relative.
    var skip: (TimeInterval) -> Bool
    /// An absolute session-relative position in seconds.
    var seek: (TimeInterval) -> Bool
}

@MainActor
protocol RemoteCommandRouting: AnyObject {
    func register(skipInterval: TimeInterval, handlers: RemoteCommandHandlers)
    func unregister()
}

/// Plays real silence through the audio session so iOS keeps the app running while no chunk
/// is audible (silence gaps, chunk downloads) with the screen locked.
@MainActor
protocol KeepAlivePlaying: AnyObject {
    func start()
    func stop()
}

struct PlaybackSessionServices {
    let audioSession: AudioSessionControlling
    let nowPlaying: NowPlayingPublishing
    let remoteCommands: RemoteCommandRouting
    let keepAlive: KeepAlivePlaying
    /// Warms the encrypted cache for a chunk further ahead than the preloaded one.
    let prefetch: (URL) async -> Void
    /// Monotonic seconds for gap clocks.
    let now: () -> TimeInterval

    @MainActor
    static func live() -> PlaybackSessionServices {
        PlaybackSessionServices(
            audioSession: MeditationAudioSession.shared,
            nowPlaying: SessionNowPlaying(),
            remoteCommands: SessionRemoteCommands(),
            keepAlive: SilenceKeepAlive(),
            prefetch: { await EncryptedAudioCache.shared.prefetch($0) },
            now: { ProcessInfo.processInfo.systemUptime }
        )
    }
}

/// Runs `body` on the main actor: inline when already on the main thread (AVAudioPlayer delegate
/// and MPRemoteCommand callbacks), otherwise on the next main-queue turn.
func runOnMain(_ body: @escaping @MainActor () -> Void) {
    if Thread.isMainThread {
        MainActor.assumeIsolated(body)
    } else {
        DispatchQueue.main.async { MainActor.assumeIsolated(body) }
    }
}
