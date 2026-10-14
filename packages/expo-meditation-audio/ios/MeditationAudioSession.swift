//
//  MeditationAudioSession.swift
//  MeditationSDK
//
//  The single owner of AVAudioSession for the module. The meditation and the ambient bed each
//  claim it; it is configured as .playback / .spokenAudio, activated on the first claim and
//  deactivated with notifyOthersOnDeactivation only when the last claim is released.
//

import AVFoundation
import os

@MainActor
final class MeditationAudioSession: AudioSessionControlling {
    enum Owner: Hashable {
        case meditation
        case ambient
    }

    static let shared = MeditationAudioSession()

    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "AudioSession")

    private var owners: Set<Owner> = []
    private var observers: [NSObjectProtocol] = []

    /// The meditation strategy's handler. The session reports to whoever is playing.
    var onEvent: ((AudioSessionEvent) -> Void)?

    /// The ambient bed's handler. AVAudioPlayer does not pause itself when the output goes away,
    /// so the bed needs the same events as the meditation.
    var onAmbientEvent: ((AudioSessionEvent) -> Void)?

    private init() {
        let center = NotificationCenter.default
        let session = AVAudioSession.sharedInstance()
        observers.append(center.addObserver(
            forName: AVAudioSession.interruptionNotification, object: session, queue: .main
        ) { [weak self] note in
            guard let event = Self.interruptionEvent(note.userInfo) else { return }
            runOnMain { self?.dispatch(event) }
        })
        observers.append(center.addObserver(
            forName: AVAudioSession.routeChangeNotification, object: session, queue: .main
        ) { [weak self] note in
            guard Self.isOutputLost(note.userInfo) else { return }
            runOnMain { self?.dispatch(.outputLost) }
        })
    }

    private func dispatch(_ event: AudioSessionEvent) {
        onEvent?(event)
        onAmbientEvent?(event)
    }

    // MARK: - AudioSessionControlling (the meditation's claim)

    func configure() {
        do {
            try ensureCategory()
        } catch {
            Self.logger.error("Failed to set audio session category: \(error.localizedDescription, privacy: .public)")
        }
    }

    @discardableResult
    func activate() -> Bool {
        do {
            try activate(for: .meditation)
            return true
        } catch {
            Self.logger.error("Failed to activate audio session: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    func deactivate() {
        release(.meditation)
    }

    // MARK: - Claims

    func activate(for owner: Owner) throws {
        try ensureCategory()
        try AVAudioSession.sharedInstance().setActive(true)
        owners.insert(owner)
    }

    func release(_ owner: Owner) {
        guard owners.remove(owner) != nil, owners.isEmpty else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            Self.logger.error("Failed to deactivate audio session: \(error.localizedDescription, privacy: .public)")
        }
    }

    // MARK: - Private

    /// Sets the category only when another library changed it, so the configuration is applied
    /// once and never re-set per chunk.
    private func ensureCategory() throws {
        let session = AVAudioSession.sharedInstance()
        guard session.category != .playback || session.mode != .spokenAudio else { return }
        try session.setCategory(.playback, mode: .spokenAudio)
    }

    private nonisolated static func interruptionEvent(_ userInfo: [AnyHashable: Any]?) -> AudioSessionEvent? {
        guard let raw = userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw)
        else { return nil }
        switch type {
        case .began:
            return .interruptionBegan
        case .ended:
            let options = (userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt)
                .map(AVAudioSession.InterruptionOptions.init(rawValue:)) ?? []
            return .interruptionEnded(shouldResume: options.contains(.shouldResume))
        @unknown default:
            return nil
        }
    }

    private nonisolated static func isOutputLost(_ userInfo: [AnyHashable: Any]?) -> Bool {
        guard let raw = userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt else { return false }
        return AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable
    }
}
