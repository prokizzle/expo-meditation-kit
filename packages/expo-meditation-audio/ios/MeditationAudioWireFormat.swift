//
//  MeditationAudioWireFormat.swift
//  FeelingMindful
//
//  Pure helpers shared by the Expo module bridge and the test target.
//  No ExpoModulesCore deps — keeps these reachable from `tuist test`.
//

import Foundation

enum MeditationAudioWireFormat {

    /// Computes silence gap (ms) to insert between chunks so total session
    /// duration matches the user-requested target. Returns 0 when there's
    /// fewer than 2 chunks (no gaps) or when audio already exceeds target.
    static func computeSilenceMs(audioDurationsMs: [Double], targetDurationMs: Double) -> Double {
        let totalAudioMs = audioDurationsMs.reduce(0, +)
        let count = audioDurationsMs.count
        guard count > 1 else { return 0 }
        return max(0, (targetDurationMs - totalAudioMs) / Double(count - 1))
    }

    /// Silence (ms) after the last chunk so a single-chunk session lasts the target: with one
    /// chunk there is no gap to pad. Zero with several chunks (the gaps carry the padding) or
    /// when the audio already reaches the target.
    static func computeTrailingSilenceMs(audioDurationsMs: [Double], targetDurationMs: Double) -> Double {
        guard audioDurationsMs.count == 1 else { return 0 }
        return max(0, targetDurationMs - audioDurationsMs[0])
    }

    /// Whether a prepare keeps the loaded session's start for its mindful sample. Only a prepare JS
    /// marks `resume` (the re-signed recovery of a failed session) of the very same chunks does;
    /// every other prepare, including a later reopen of the same lesson, starts a fresh sample.
    static func keepsSessionStart(resume: Bool, chunkIds: [String], preparedChunkIds: [String]) -> Bool {
        resume && !chunkIds.isEmpty && chunkIds == preparedChunkIds
    }

    /// Serializes a `PlaybackState` into the JS-bridge wire payload.
    static func wireState(_ newState: PlaybackState) -> [String: Any] {
        var payload: [String: Any] = [:]
        let wire: String
        switch newState {
        case .idle: wire = "idle"
        case .loading: wire = "loading"
        case .ready: wire = "ready"
        case .playing: wire = "playing"
        case .paused: wire = "paused"
        case .finished: wire = "finished"
        case let .error(message):
            wire = "error"
            payload["message"] = message
        }
        payload["state"] = wire
        return payload
    }

    /// The session cover URL for Now Playing. Only https and file URLs are loaded; anything else
    /// (or nothing) shows the app icon.
    static func artworkURL(_ raw: String?) -> URL? {
        guard let raw, !raw.isEmpty, let url = URL(string: raw) else { return nil }
        return url.scheme == "https" || url.isFileURL ? url : nil
    }
}
