//
//  SilenceKeepAlive.swift
//  MeditationSDK
//
//  Loops a real silent audio file while the meditation is playing. iOS keeps a background app
//  running only while it plays audio; without this, a silence gap or a chunk download with the
//  screen locked would let the app suspend and the session stall.
//

import AVFoundation
import os

@MainActor
final class SilenceKeepAlive: KeepAlivePlaying {
    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "KeepAlive")
    private static let sampleRate: Double = 44100

    private var player: AVAudioPlayer?

    func start() {
        do {
            let player = try self.player ?? makePlayer()
            self.player = player
            if !player.isPlaying { player.play() }
        } catch {
            Self.logger.error("Silence keep-alive failed: \(error.localizedDescription, privacy: .public)")
        }
    }

    func stop() {
        player?.pause()
    }

    deinit {
        player?.stop()
    }

    private func makePlayer() throws -> AVAudioPlayer {
        let player = try AVAudioPlayer(contentsOf: try Self.silenceFile())
        player.numberOfLoops = -1
        player.prepareToPlay()
        return player
    }

    /// One second of zeroed PCM, written once to Caches.
    private static func silenceFile() throws -> URL {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let url = caches.appendingPathComponent("meditation-audio-silence.caf")
        if FileManager.default.fileExists(atPath: url.path) { return url }

        guard let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(sampleRate))
        else { throw KeepAliveError.bufferUnavailable }
        buffer.frameLength = buffer.frameCapacity
        if let samples = buffer.floatChannelData?[0] {
            samples.update(repeating: 0, count: Int(buffer.frameLength))
        }
        let partial = url.appendingPathExtension("partial")
        try? FileManager.default.removeItem(at: partial)
        do {
            let file = try AVAudioFile(forWriting: partial, settings: format.settings)
            try file.write(from: buffer)
        }
        try FileManager.default.moveItem(at: partial, to: url)
        return url
    }

    private enum KeepAliveError: Error {
        case bufferUnavailable
    }
}
