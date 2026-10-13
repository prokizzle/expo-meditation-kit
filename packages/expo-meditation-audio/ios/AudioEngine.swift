//
//  AudioEngine.swift
//  FeelingMindful
//
//  Low-level audio playback engine protocol and implementation.
//

import AVFoundation
import Combine
import Foundation
import MediaPlayer
import os
import UIKit

// MARK: - AVAudioEngineImpl

/// AVAudioPlayer-based implementation of AudioEngine.
///
/// Uses AVAudioPlayer for simple, reliable audio playback.
/// Handles both local files and remote URLs by downloading
/// remote content before playback.
///
/// Per Apple HIG, handles audio interruptions gracefully:
/// - Pauses on interruption began
/// - Optionally resumes on interruption ended (if resumable)
/// - Notifies clients via callbacks
final class AVAudioEngineImpl: NSObject, AudioEngine {
    // MARK: - Properties

    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "AudioEngine")

    private var player: AVAudioPlayer?
    private let urlSession: URLSession

    /// Temporary decrypted file to clean up after playback.
    private var currentTempFile: URL?

    /// Stored targets for remote command center (for scoped removal).
    private var remoteCommandTargets: [Any] = []

    /// Whether we were playing before an interruption occurred.
    private var wasPlayingBeforeInterruption = false

    /// Title for Now Playing info (set before calling load).
    var nowPlayingTitle: String?

    /// Artist/subtitle for Now Playing info.
    var nowPlayingArtist: String = ""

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

    /// Called when playback finishes naturally.
    var onPlaybackFinished: (() -> Void)?

    /// Called when an audio interruption begins (e.g., phone call).
    var onInterruptionBegan: (() -> Void)?

    /// Called when an audio interruption ends.
    /// The Bool indicates whether playback can/should resume.
    var onInterruptionEnded: ((_ shouldResume: Bool) -> Void)?

    // MARK: - Initialization

    /// Creates a new audio engine with the specified URL session.
    ///
    /// - Parameter urlSession: The URL session for downloading remote audio.
    init(urlSession: URLSession = .shared) {
        self.urlSession = urlSession
        super.init()
        setupInterruptionHandling()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        clearRemoteCommandCenter()
        clearNowPlayingInfo()
        cleanupTempFile()
        Self.logger.debug("deinit")
    }

    /// Removes the temporary decrypted audio file.
    private func cleanupTempFile() {
        guard let tempFile = currentTempFile else { return }
        try? FileManager.default.removeItem(at: tempFile)
        currentTempFile = nil

        Self.logger.debug("Cleaned up temp file: \(tempFile.lastPathComponent, privacy: .public)")
    }

    // MARK: - Remote Command Center (AirPods/Bluetooth Controls)

    /// Sets up handlers for play/pause buttons on AirPods, Bluetooth headphones, and lock screen.
    private func setupRemoteCommandCenter() {
        clearRemoteCommandCenter()
        let center = MPRemoteCommandCenter.shared()

        center.playCommand.isEnabled = true
        remoteCommandTargets.append(center.playCommand.addTarget { [weak self] _ in
            self?.play(); return .success
        })

        center.pauseCommand.isEnabled = true
        remoteCommandTargets.append(center.pauseCommand.addTarget { [weak self] _ in
            self?.pause(); return .success
        })

        center.togglePlayPauseCommand.isEnabled = true
        remoteCommandTargets.append(center.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            if self.isPlaying { self.pause() } else { self.play() }
            return .success
        })

        remoteCommandTargets.append(contentsOf: [setupSeekCommand(center)])
        Self.logger.debug("Remote command center configured")
    }

    private func setupSeekCommand(_ center: MPRemoteCommandCenter) -> Any {
        center.changePlaybackPositionCommand.isEnabled = true
        return center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self,
                  let positionEvent = event as? MPChangePlaybackPositionCommandEvent
            else { return .commandFailed }
            self.seek(to: positionEvent.positionTime)
            return .success
        }
    }

    /// Clears only the remote command handlers owned by this engine instance.
    private func clearRemoteCommandCenter() {
        let commandCenter = MPRemoteCommandCenter.shared()
        for target in remoteCommandTargets {
            commandCenter.playCommand.removeTarget(target)
            commandCenter.pauseCommand.removeTarget(target)
            commandCenter.togglePlayPauseCommand.removeTarget(target)
            commandCenter.changePlaybackPositionCommand.removeTarget(target)
        }
        remoteCommandTargets.removeAll()
    }

    /// Updates the Now Playing info displayed on lock screen and Control Center.
    private func updateNowPlayingInfo() {
        var info = [String: Any]()

        info[MPMediaItemPropertyTitle] = nowPlayingTitle ?? "Meditation"
        info[MPMediaItemPropertyArtist] = nowPlayingArtist
        info[MPMediaItemPropertyPlaybackDuration] = duration
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = currentTime
        info[MPNowPlayingInfoPropertyPlaybackRate] = isPlaying ? 1.0 : 0.0

        // Use app icon as album artwork
        if let appIcon = loadAppIcon() {
            let artwork = MPMediaItemArtwork(boundsSize: appIcon.size) { _ in appIcon }
            info[MPMediaItemPropertyArtwork] = artwork
        }

        MPNowPlayingInfoCenter.default().nowPlayingInfo = info

        let nowPlayingInfo = "title=\(nowPlayingTitle ?? "nil") duration=\(duration) rate=\(isPlaying ? 1.0 : 0.0)"
        Self.logger.debug("Now Playing updated: \(nowPlayingInfo, privacy: .public)")
    }

    /// Clears the Now Playing info.
    private func clearNowPlayingInfo() {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    /// Loads the app icon for use as album artwork.
    private func loadAppIcon() -> UIImage? {
        // Try to load from bundle's icon files
        if let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
           let primaryIcon = icons["CFBundlePrimaryIcon"] as? [String: Any],
           let iconFiles = primaryIcon["CFBundleIconFiles"] as? [String],
           let lastIcon = iconFiles.last,
           let icon = UIImage(named: lastIcon)
        {
            return icon
        }

        // Fallback: Try common icon names
        let iconNames = ["AppIcon60x60", "AppIcon76x76", "AppIcon", "Icon-60", "Icon"]
        for name in iconNames {
            if let icon = UIImage(named: name) {
                return icon
            }
        }

        // Fallback: Try loading "NowPlayingArtwork" from assets (custom image)
        return UIImage(named: "NowPlayingArtwork")
    }

    // MARK: - Interruption Handling

    /// Sets up observers for audio session interruptions per HIG guidelines.
    private func setupInterruptionHandling() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioSessionInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance()
        )
    }

    /// Handles audio session interruptions (phone calls, Siri, other apps).
    @objc private func handleAudioSessionInterruption(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let typeValue = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue)
        else { return }

        switch type {
        case .began:
            wasPlayingBeforeInterruption = isPlaying
            if isPlaying { pause() }
            onInterruptionBegan?()
            let wasPlaying = wasPlayingBeforeInterruption
            Self.logger.debug("Interruption began, was playing: \(wasPlaying, privacy: .public)")

        case .ended:
            handleInterruptionEnded(userInfo: userInfo)

        @unknown default:
            break
        }
    }

    private func handleInterruptionEnded(userInfo: [AnyHashable: Any]) {
        var shouldResume = false
        if let optionsValue = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt {
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsValue)
            shouldResume = options.contains(.shouldResume) && wasPlayingBeforeInterruption
        }
        onInterruptionEnded?(shouldResume)
        if shouldResume {
            play()
        } else {
            do {
                try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            } catch {
                Self.logger.error("Failed to deactivate audio session: \(error, privacy: .public)")
            }
        }
        Self.logger.debug("Interruption ended, should resume: \(shouldResume, privacy: .public)")
    }

    /// Handles audio route changes (headphones disconnected, etc.).
    /// Per HIG, pause immediately when headphones disconnect.
    @objc private func handleRouteChange(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let reasonValue = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: reasonValue)
        else {
            return
        }

        switch reason {
        case .oldDeviceUnavailable:
            // Headphones were disconnected - pause immediately per HIG
            if isPlaying {
                pause()
                onInterruptionBegan?()

                Self.logger.warning("Headphones disconnected, paused playback")
            }

        default:
            break
        }
    }

    // MARK: - AudioEngine Methods

    func load(url: URL) async throws {
        try await configureAudioSession()
        let localURL = try await resolveLocalURL(for: url)
        do {
            try initializePlayer(localURL: localURL)
        } catch {
            // A cached file that will not open as audio would fail every later load of the
            // same object; drop it so the next attempt downloads again (SAT-128).
            if !url.isFileURL {
                await EncryptedAudioCache.shared.invalidate(url)
            }
            throw error
        }
    }

    private func configureAudioSession() async throws {
        do {
            // .playback category allows background audio and Now Playing controls
            try await MainActor.run {
                try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
                try AVAudioSession.sharedInstance().setActive(true)
                UIApplication.shared.beginReceivingRemoteControlEvents()
                Self.logger.debug("beginReceivingRemoteControlEvents called")
            }
        } catch {
            throw AudioEngineError.audioSessionFailed(error)
        }
    }

    private func resolveLocalURL(for url: URL) async throws -> URL {
        guard !url.isFileURL else { return url }
        do {
            let localURL = try await EncryptedAudioCache.shared.getPlayableURL(for: url)
            currentTempFile = localURL
            return localURL
        } catch {
            throw AudioEngineError.downloadFailed(error)
        }
    }

    private func initializePlayer(localURL: URL) throws {
        do {
            player = try AVAudioPlayer(contentsOf: localURL)
            player?.delegate = self
            player?.prepareToPlay()
            setupRemoteCommandCenter()
            updateNowPlayingInfo()
        } catch {
            throw AudioEngineError.playerInitFailed(error)
        }
    }

    func play() {
        player?.play()
        updateNowPlayingInfo()
    }

    func pause() {
        player?.pause()
        updateNowPlayingInfo()
    }

    func seek(to time: TimeInterval) {
        guard let player = player else { return }
        // Clamp time to valid range
        let clampedTime = max(0, min(time, player.duration))
        player.currentTime = clampedTime
        // Update lock screen progress
        updateNowPlayingInfo()
    }

    /// Sets volume immediately.
    func setVolume(_ volume: Float) {
        player?.volume = volume
    }

    /// Fades volume to a target over a duration using AVAudioPlayer's built-in fade.
    func fadeVolume(to volume: Float, duration: TimeInterval) {
        player?.setVolume(volume, fadeDuration: duration)
    }

    func stop() {
        teardown(releasingSession: true)
    }

    func stopForTransition() {
        teardown(releasingSession: false)
    }

    private func teardown(releasingSession: Bool) {
        player?.stop()
        player = nil

        // Clear remote controls and Now Playing info
        clearRemoteCommandCenter()
        clearNowPlayingInfo()

        // Stop receiving remote control events (balances beginReceivingRemoteControlEvents).
        // Synchronous, never main.async: a chunk transition tears this engine down and then calls load(), and
        // load's begin call runs on the main actor straight away. A deferred end would land
        // after that begin and switch the new chunk's lock-screen controls off.
        if Thread.isMainThread {
            UIApplication.shared.endReceivingRemoteControlEvents()
        } else {
            DispatchQueue.main.sync {
                UIApplication.shared.endReceivingRemoteControlEvents()
            }
        }

        // Remove decrypted temp file immediately (content protection)
        cleanupTempFile()

        // Deactivate the audio session only when playback is really over. Between chunks the
        // next engine's load() reactivates it at once, and notifying others in that gap lets
        // another app's audio resume mid-meditation.
        guard releasingSession else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            Self.logger.error("Failed to deactivate audio session on stop: \(error, privacy: .public)")
        }
    }
}
