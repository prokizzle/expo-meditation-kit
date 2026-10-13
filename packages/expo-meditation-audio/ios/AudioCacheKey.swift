//
//  AudioCacheKey.swift
//  MeditationSDK
//
//  Cache identity for remote audio, shared by the encrypted chunk cache and the
//  ambient cache. Mirrors Android `AudioCacheKey.kt` (SAT-128).
//

import CryptoKit
import Foundation

enum AudioCacheKey {
    /// Path segment of a Supabase Storage signed URL. Its `token` query parameter changes on
    /// every signing while the object stays the same.
    private static let supabaseSignedPath = "/storage/v1/object/sign/"

    /// The part of `url` that names the audio object.
    ///
    /// A Supabase signed URL drops its query string, so re-signing the same object hits the
    /// same cache entry. Every other URL keeps its query: a Firebase download URL's token
    /// identifies the object.
    static func identity(for url: URL) -> String {
        guard url.path.contains(supabaseSignedPath),
              var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else { return url.absoluteString }
        components.query = nil
        components.fragment = nil
        return components.string ?? url.absoluteString
    }

    /// SHA-256 hex of `identity(for:)`, used as the on-disk file name.
    static func key(for url: URL) -> String {
        SHA256.hash(data: Data(identity(for: url).utf8))
            .map { String(format: "%02x", $0) }
            .joined()
    }

    /// Throws for an HTTP response outside 2xx, so an error body is never cached as audio.
    /// A non-HTTP response (a file URL) passes.
    static func validateDownload(response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse else { return }
        guard (200 ... 299).contains(http.statusCode) else {
            throw DownloadError.httpStatus(http.statusCode)
        }
    }

    enum DownloadError: LocalizedError, Equatable {
        case httpStatus(Int)

        /// Names the status only: the signed URL carries its access token, and this message
        /// reaches the JS error path and Sentry.
        var errorDescription: String? {
            switch self {
            case let .httpStatus(code):
                return "Audio download failed: HTTP \(code)"
            }
        }
    }
}
