//
//  SessionNowPlaying.swift
//  MeditationSDK
//
//  Session-level Now Playing for the lock screen and Control Center: one entry for the whole
//  meditation (session duration and elapsed), kept through chunk transitions and silence gaps.
//

import MediaPlayer
import os
import UIKit

@MainActor
final class SessionNowPlaying: NowPlayingPublishing {
    private static let logger = Logger(subsystem: "com.feelingmindful.meditation-audio", category: "NowPlaying")

    private var info: [String: Any] = [:]
    private var artworkURL: URL?
    private var isActive = false

    func begin(title: String, artist: String, artworkURL: URL?) {
        isActive = true
        self.artworkURL = artworkURL
        info = [
            MPMediaItemPropertyTitle: title.isEmpty ? "Meditation" : title,
            MPMediaItemPropertyArtist: artist,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
        ]
        let cached = artworkURL.flatMap { NowPlayingArtwork.shared.cached(for: $0) }
        setArtwork(cached ?? Self.appIcon())
        if cached == nil, let artworkURL { loadArtwork(artworkURL) }
        publish()
    }

    func update(elapsed: TimeInterval, duration: TimeInterval, rate: Double) {
        guard isActive else { return }
        info[MPMediaItemPropertyPlaybackDuration] = duration
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = elapsed
        info[MPNowPlayingInfoPropertyPlaybackRate] = rate
        info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = 1.0
        publish()
    }

    func end() {
        isActive = false
        artworkURL = nil
        info = [:]
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    // MARK: - Artwork

    /// Downloads the cover once and swaps it in when it arrives; the app icon shows until then.
    private func loadArtwork(_ url: URL) {
        Task { @MainActor [weak self] in
            guard let image = await NowPlayingArtwork.shared.load(url) else { return }
            guard let self, self.isActive, self.artworkURL == url else { return }
            self.setArtwork(image)
            self.publish()
        }
    }

    private func setArtwork(_ image: UIImage?) {
        guard let image else { return }
        info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
    }

    private func publish() {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    /// The app icon, the fallback artwork when there is no cover or it fails to load.
    private static func appIcon() -> UIImage? {
        if let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
           let primary = icons["CFBundlePrimaryIcon"] as? [String: Any],
           let files = primary["CFBundleIconFiles"] as? [String],
           let last = files.last,
           let icon = UIImage(named: last)
        {
            return icon
        }
        for name in ["AppIcon60x60", "AppIcon76x76", "AppIcon", "Icon-60", "Icon", "NowPlayingArtwork"] {
            if let icon = UIImage(named: name) { return icon }
        }
        logger.debug("No app icon found for Now Playing artwork")
        return nil
    }
}
