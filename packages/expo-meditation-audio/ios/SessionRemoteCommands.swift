//
//  SessionRemoteCommands.swift
//  MeditationSDK
//
//  MPRemoteCommandCenter targets for one meditation session: play, pause, toggle, skip 15s
//  either way and scrubbing. Registered once per session; every command goes to the strategy,
//  so JS receives the same state and progress events as for an in-app tap.
//

import MediaPlayer
import os

@MainActor
final class SessionRemoteCommands: RemoteCommandRouting {
    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "RemoteCommands")

    private var targets: [(MPRemoteCommand, Any)] = []
    private var handlers: RemoteCommandHandlers?

    func register(skipInterval: TimeInterval, handlers: RemoteCommandHandlers) {
        self.handlers = handlers
        guard targets.isEmpty else { return }
        let center = MPRemoteCommandCenter.shared()

        add(center.playCommand) { $0.play() }
        add(center.pauseCommand) { $0.pause() }
        add(center.togglePlayPauseCommand) { $0.togglePlayPause() }

        center.skipForwardCommand.preferredIntervals = [NSNumber(value: skipInterval)]
        center.skipBackwardCommand.preferredIntervals = [NSNumber(value: skipInterval)]
        add(center.skipForwardCommand) { $0.skip(Self.interval(of: $1, fallback: skipInterval)) }
        add(center.skipBackwardCommand) { $0.skip(-Self.interval(of: $1, fallback: skipInterval)) }
        add(center.changePlaybackPositionCommand) { handlers, event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return false }
            return handlers.seek(event.positionTime)
        }

        // Skip buttons replace track buttons; a meditation has no next track.
        center.nextTrackCommand.isEnabled = false
        center.previousTrackCommand.isEnabled = false
        Self.logger.debug("Remote commands registered")
    }

    func unregister() {
        for (command, target) in targets {
            command.removeTarget(target)
            command.isEnabled = false
        }
        targets.removeAll()
        handlers = nil
    }

    private func add(_ command: MPRemoteCommand, _ action: @escaping (RemoteCommandHandlers) -> Bool) {
        add(command) { handlers, _ in action(handlers) }
    }

    private func add(
        _ command: MPRemoteCommand,
        _ action: @escaping (RemoteCommandHandlers, MPRemoteCommandEvent) -> Bool
    ) {
        command.isEnabled = true
        let target = command.addTarget { [weak self] event in
            // MPRemoteCommandCenter calls targets on the main thread.
            MainActor.assumeIsolated {
                guard let handlers = self?.handlers else { return .commandFailed }
                return action(handlers, event) ? .success : .commandFailed
            }
        }
        targets.append((command, target))
    }

    private nonisolated static func interval(of event: MPRemoteCommandEvent, fallback: TimeInterval) -> TimeInterval {
        (event as? MPSkipIntervalCommandEvent)?.interval ?? fallback
    }
}
