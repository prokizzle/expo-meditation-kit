//
//  NowPlayingArtwork.swift
//  MeditationSDK
//
//  The session cover for the lock screen and Control Center. JS hands an https or file URL in
//  the session metadata (`artworkUrl`); this downloads it once, keeps it on disk under the same
//  identity as cached audio (a re-signed Supabase URL is the same cover), and falls back to the
//  app icon whenever there is no cover or it cannot be loaded.
//

import Foundation
import os
import UIKit

final class NowPlayingArtwork: @unchecked Sendable {
    static let shared = NowPlayingArtwork()

    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "Artwork")
    private let memory = NSCache<NSString, UIImage>()
    private let urlSession: URLSession
    private let directory: URL

    init(urlSession: URLSession = .shared, directory: URL? = nil) {
        self.urlSession = urlSession
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        self.directory = directory ?? caches.appendingPathComponent("NowPlayingArtwork", isDirectory: true)
    }

    /// The cover already in memory or on disk, without touching the network.
    func cached(for url: URL) -> UIImage? {
        let key = AudioCacheKey.key(for: url) as NSString
        if let image = memory.object(forKey: key) { return image }
        guard let image = UIImage(contentsOfFile: fileURL(for: url).path) else { return nil }
        memory.setObject(image, forKey: key)
        return image
    }

    /// The cover, downloading it when it is not cached. Nil when it cannot be loaded: the caller
    /// shows the app icon instead.
    func load(_ url: URL) async -> UIImage? {
        if let image = cached(for: url) { return image }
        do {
            let data: Data
            if url.isFileURL {
                data = try Data(contentsOf: url)
            } else {
                let (body, response) = try await urlSession.data(from: url)
                try AudioCacheKey.validateDownload(response: response)
                data = body
            }
            guard let image = UIImage(data: data) else { return nil }
            memory.setObject(image, forKey: AudioCacheKey.key(for: url) as NSString)
            if !url.isFileURL { store(data, for: url) }
            return image
        } catch {
            // The URL carries a signing token: log the failure kind only.
            Self.logger.error("artwork load failed: \(String(describing: type(of: error)), privacy: .public)")
            return nil
        }
    }

    private func fileURL(for url: URL) -> URL {
        directory.appendingPathComponent(AudioCacheKey.key(for: url))
    }

    private func store(_ data: Data, for url: URL) {
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            try data.write(to: fileURL(for: url), options: .atomic)
        } catch {
            Self.logger.error("artwork cache write failed: \(error.localizedDescription, privacy: .public)")
        }
    }
}
