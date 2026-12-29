//
//  EncryptedAudioCache.swift
//
//  Secure audio caching with AES-GCM encryption to protect content.
//

import CryptoKit
import Foundation
import os
import Security

// MARK: - EncryptedAudioCache

/// Manages encrypted caching of audio content to prevent unauthorized access.
///
/// Uses AES-GCM encryption with a key stored in Keychain. Downloaded audio
/// is encrypted before saving to disk and decrypted only during playback.
/// Files use `.completeUntilFirstUserAuthentication`: protected at rest until the first unlock
/// after a restart, and readable afterwards with the screen locked, which a meditation that
/// moves to its next chunk on a locked phone needs. `.complete` made that load fail.
///
/// Uses Swift actor isolation to serialize concurrent access. A download in flight is shared:
/// a prefetch and a load of the same object (or two prefetches) wait on one download, and the
/// atomic write prevents partial-write corruption.
actor EncryptedAudioCache {
    // MARK: - Singleton

    static let shared = EncryptedAudioCache()

    // MARK: - Properties

    private static let logger = Logger(
        subsystem: "expo.modules.meditationaudio",
        category: "EncryptedAudioCache"
    )
    private let urlSession: URLSession
    private let fileManager = FileManager.default
    private let keychainService = "expo.modules.meditationaudio.cache"
    private let keychainAccount = "encryption-key"

    /// The protection class for cache files and their directory.
    static let fileProtection = FileProtectionType.completeUntilFirstUserAuthentication

    /// Set once the directory itself carries `fileProtection`.
    private var directoryProtectionMigrated = false

    /// Downloads in flight, by cache key.
    private let downloads = SharedInFlightWork()

    /// Set once this process has swept the decrypted-files directory (BOI-26).
    private var sweptDecryptedFiles = false

    /// The directory decrypted chunks are written to. The first call in a process deletes what an
    /// earlier run left behind: no engine of this process can hold one of those files yet, since
    /// every decrypted file comes through this actor.
    private func decryptedDirectory() -> URL {
        let directory = DecryptedAudioFiles.directory()
        if !sweptDecryptedFiles {
            sweptDecryptedFiles = true
            let removed = DecryptedAudioFiles.sweep(directory, fileManager: fileManager)
            if removed > 0 {
                Self.logger.info("Removed \(removed, privacy: .public) decrypted file(s) left by an earlier run")
            }
        }
        if !fileManager.fileExists(atPath: directory.path) {
            try? fileManager.createDirectory(
                at: directory,
                withIntermediateDirectories: true,
                attributes: [.protectionKey: Self.fileProtection]
            )
        }
        return directory
    }

    /// Directory for encrypted audio cache.
    private var cacheDirectory: URL {
        let caches = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first!
        let audioCache = caches.appendingPathComponent("EncryptedAudio", isDirectory: true)

        if !fileManager.fileExists(atPath: audioCache.path) {
            do {
                try fileManager.createDirectory(
                    at: audioCache,
                    withIntermediateDirectories: true,
                    attributes: [.protectionKey: Self.fileProtection]
                )
                directoryProtectionMigrated = true
            } catch {
                Self.logger.error("Failed to create cache directory: \(error.localizedDescription)")
            }
        } else if !directoryProtectionMigrated {
            // Directories created by earlier builds carry `.complete`.
            directoryProtectionMigrated = migrateProtectionIfNeeded(at: audioCache)
        }

        return audioCache
    }

    // MARK: - Initialization

    /// Supplies the AES key. `nil` uses the Keychain key; tests inject fixed keys.
    private let encryptionKeyOverride: (@Sendable () throws -> SymmetricKey)?

    /// Internal so tests can use a stubbed URLSession and a fixed key; the app uses `shared`.
    init(
        urlSession: URLSession = .shared,
        encryptionKey: (@Sendable () throws -> SymmetricKey)? = nil
    ) {
        self.urlSession = urlSession
        encryptionKeyOverride = encryptionKey
    }

    // MARK: - Public Methods

    /// Gets a playable URL for the audio, downloading and encrypting if needed.
    ///
    /// - Parameter remoteURL: The remote URL of the audio content.
    /// - Returns: A local file URL that can be used for playback.
    /// - Throws: An error if download or decryption fails.
    func getPlayableURL(for remoteURL: URL) async throws -> URL {
        let cacheKey = cacheKey(for: remoteURL)
        let encryptedPath = cacheDirectory.appendingPathComponent(cacheKey + ".enc")

        // Check if already cached
        if fileManager.fileExists(atPath: encryptedPath.path) {
            Self.logger.debug("Cache hit: \(cacheKey.prefix(8), privacy: .public)...")
            migrateProtectionIfNeeded(at: encryptedPath)
            do {
                return try decryptToTemporaryFile(encryptedPath: encryptedPath)
            } catch where Self.isProtectedDataUnavailable(error) {
                // A file an earlier build wrote with `.complete` cannot be read while the phone
                // is locked, nor migrated. Download it again under the new protection class.
                Self.logger.warning("Cached chunk unreadable while locked; downloading again")
            } catch {
                // A truncated, corrupt or other-key entry would fail every later load the same
                // way (Android drops it too). Delete it and download the chunk afresh.
                Self.logger.warning("Cached chunk undecryptable; deleting and downloading again: \(error.localizedDescription)")
                removeEntry(at: encryptedPath)
            }
        }

        try await storeEncrypted(from: remoteURL, to: encryptedPath, key: cacheKey)

        // Return decrypted temp file for playback
        return try decryptToTemporaryFile(encryptedPath: encryptedPath)
    }

    /// Prefetches audio content in the background without returning a playable URL.
    ///
    /// Use this to warm the cache before playback is needed.
    /// If already cached, returns immediately.
    ///
    /// - Parameter remoteURL: The remote URL of the audio content.
    func prefetch(_ remoteURL: URL) async {
        let cacheKey = cacheKey(for: remoteURL)
        let encryptedPath = cacheDirectory.appendingPathComponent(cacheKey + ".enc")

        // Already cached
        if fileManager.fileExists(atPath: encryptedPath.path) {
            migrateProtectionIfNeeded(at: encryptedPath)
            Self.logger.debug("Prefetch: already cached")
            return
        }

        // Download and encrypt in background
        do {
            Self.logger.debug("Prefetching: \(remoteURL.lastPathComponent, privacy: .public)")
            try await storeEncrypted(from: remoteURL, to: encryptedPath, key: cacheKey)
        } catch {
            let errMsg = error.localizedDescription
            Self.logger.error("Prefetch failed for \(remoteURL.lastPathComponent, privacy: .public): \(errMsg)")
        }
    }

    /// Deletes the cache entry for `remoteURL`, so the next load downloads it again.
    ///
    /// Called when a cached file will not open as audio: without this, every later load of the
    /// same object would hit the bad entry.
    func invalidate(_ remoteURL: URL) {
        removeEntry(at: cacheDirectory.appendingPathComponent(cacheKey(for: remoteURL) + ".enc"))
    }

    /// Deletes the encrypted entry at `encryptedPath`, if there is one.
    private func removeEntry(at encryptedPath: URL) {
        guard fileManager.fileExists(atPath: encryptedPath.path) else { return }
        do {
            try fileManager.removeItem(at: encryptedPath)
        } catch {
            Self.logger.warning("Failed to invalidate cache entry: \(error.localizedDescription)")
        }
    }

    /// Clears all cached audio files.
    func clearCache() {
        do {
            try fileManager.removeItem(at: cacheDirectory)
        } catch {
            Self.logger.warning("Failed to clear cache directory: \(error.localizedDescription)")
        }
    }

    /// Gets the current cache size in bytes.
    func cacheSize() -> Int64 {
        guard let enumerator = fileManager.enumerator(
            at: cacheDirectory,
            includingPropertiesForKeys: [.fileSizeKey],
            options: [.skipsHiddenFiles]
        ) else { return 0 }

        var totalSize: Int64 = 0
        for case let fileURL as URL in enumerator {
            if let size = try? fileURL.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                totalSize += Int64(size)
            }
        }
        return totalSize
    }

    // MARK: - File Protection

    /// True when a file carrying `current` must move to `fileProtection`: only the stricter
    /// `.complete` class, which is unreadable while the phone is locked.
    nonisolated static func needsProtectionMigration(_ current: FileProtectionType?) -> Bool {
        current == .complete
    }

    /// True for the read error a `.complete` file gives while the device is locked.
    nonisolated static func isProtectedDataUnavailable(_ error: Error) -> Bool {
        let nsError = error as NSError
        if nsError.domain == NSCocoaErrorDomain {
            return nsError.code == NSFileReadNoPermissionError
        }
        return nsError.domain == NSPOSIXErrorDomain && nsError.code == Int(EPERM)
    }

    /// Moves `url` off `.complete` onto `fileProtection`. Returns false when it could not check
    /// or change it (for example while locked), so the caller can try again later.
    @discardableResult
    private func migrateProtectionIfNeeded(at url: URL) -> Bool {
        do {
            let current = try fileManager.attributesOfItem(atPath: url.path)[.protectionKey] as? FileProtectionType
            guard Self.needsProtectionMigration(current) else { return true }
            try fileManager.setAttributes([.protectionKey: Self.fileProtection], ofItemAtPath: url.path)
            Self.logger.debug("Migrated cache file protection: \(url.lastPathComponent.prefix(8), privacy: .public)")
            return true
        } catch {
            Self.logger.warning("Cache file protection migration failed: \(error.localizedDescription)")
            return false
        }
    }

    // MARK: - Hashing

    /// The cache file name for `url`: SHA-256 hex of `AudioCacheKey.identity(for:)`, so a
    /// re-signed Supabase URL maps to the entry its earlier signing wrote.
    ///
    /// Exposed at module visibility (`internal`) so the standalone Tuist test
    /// target can verify it via `@testable import`.
    nonisolated func cacheKey(for url: URL) -> String {
        AudioCacheKey.key(for: url)
    }

    // MARK: - Download

    /// Downloads, encrypts and writes `remoteURL` to `encryptedPath`, joining a download of the
    /// same object already in flight. Cancelling one caller (a prefetch) never cancels a download
    /// another caller still waits on; a download every caller left is cancelled and dropped, so a
    /// load that comes afterwards starts a fresh one rather than joining the cancelled one.
    private func storeEncrypted(from remoteURL: URL, to encryptedPath: URL, key: String) async throws {
        try await downloads.run(key: key) { [self] in
            try await downloadEncryptAndWrite(from: remoteURL, to: encryptedPath)
        }
    }

    private func downloadEncryptAndWrite(from remoteURL: URL, to encryptedPath: URL) async throws {
        Self.logger.debug("Downloading and encrypting: \(remoteURL.lastPathComponent, privacy: .public)")
        let audioData = try await downloadAudio(from: remoteURL)
        try Task.checkCancellation()
        let encryptedData = try encrypt(audioData)
        try encryptedData.write(to: encryptedPath, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])

        let originalSize = ByteCountFormatter.string(fromByteCount: Int64(audioData.count), countStyle: .file)
        let encryptedSize = ByteCountFormatter.string(fromByteCount: Int64(encryptedData.count), countStyle: .file)
        Self.logger.debug("Cached: \(originalSize, privacy: .public) -> \(encryptedSize, privacy: .public) encrypted")
    }

    /// Downloads `remoteURL` and returns its bytes, throwing on a non-2xx response so an HTTP
    /// error body is never encrypted into the cache.
    private func downloadAudio(from remoteURL: URL) async throws -> Data {
        let (tempURL, response) = try await urlSession.download(from: remoteURL)
        defer {
            do {
                try fileManager.removeItem(at: tempURL)
            } catch {
                Self.logger.warning("Failed to remove temp download file: \(error.localizedDescription)")
            }
        }
        try AudioCacheKey.validateDownload(response: response)
        return try Data(contentsOf: tempURL)
    }

    // MARK: - Encryption

    private func encrypt(_ data: Data) throws -> Data {
        let key = try getOrCreateEncryptionKey()
        let sealedBox = try AES.GCM.seal(data, using: key)

        guard let combined = sealedBox.combined else {
            throw CacheError.encryptionFailed
        }

        return combined
    }

    private func decrypt(_ encryptedData: Data) throws -> Data {
        let key = try getOrCreateEncryptionKey()
        let sealedBox = try AES.GCM.SealedBox(combined: encryptedData)
        return try AES.GCM.open(sealedBox, using: key)
    }

    private func decryptToTemporaryFile(encryptedPath: URL) throws -> URL {
        let encryptedData = try Data(contentsOf: encryptedPath)
        let decryptedData = try decrypt(encryptedData)

        // Write to a random name (harder to find) in the decrypted-files directory, emptied once
        // per process of whatever a crashed or killed run left there (BOI-26).
        let tempURL = DecryptedAudioFiles.makeURL(in: decryptedDirectory())

        // Use completeUntilFirstUserAuthentication so file stays accessible
        // during background playback when screen is locked. The file is still
        // protected at rest (after device restart until first unlock). Atomic, so a write that fails
        // midway leaves no partial plaintext behind.
        try decryptedData.write(to: tempURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])

        Self.logger.debug("Decrypted to temp: \(tempURL.lastPathComponent, privacy: .public)")

        return tempURL
    }

    // MARK: - Keychain Key Management

    private func getOrCreateEncryptionKey() throws -> SymmetricKey {
        if let encryptionKeyOverride {
            return try encryptionKeyOverride()
        }

        // Try to load existing key from Keychain
        if let keyData = loadKeyFromKeychain() {
            return SymmetricKey(data: keyData)
        }

        // Generate new key and store in Keychain
        let newKey = SymmetricKey(size: .bits256)
        let keyData = newKey.withUnsafeBytes { Data($0) }
        try saveKeyToKeychain(keyData)

        Self.logger.debug("Generated new encryption key")

        return newKey
    }

    private func loadKeyFromKeychain() -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
            kSecReturnData as String: true,
        ]

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)

        guard status == errSecSuccess else { return nil }
        return result as? Data
    }

    private func saveKeyToKeychain(_ keyData: Data) throws {
        // Delete existing key if present
        let deleteQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
        ]
        SecItemDelete(deleteQuery as CFDictionary)

        // Add new key with strong protection
        let addQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
            kSecValueData as String: keyData,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]

        let status = SecItemAdd(addQuery as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw CacheError.keychainError(status)
        }
    }

    // MARK: - Errors

    enum CacheError: LocalizedError {
        case encryptionFailed
        case decryptionFailed
        case keychainError(OSStatus)

        var errorDescription: String? {
            switch self {
            case .encryptionFailed:
                return "Failed to encrypt audio content"
            case .decryptionFailed:
                return "Failed to decrypt audio content"
            case let .keychainError(status):
                return "Keychain error: \(status)"
            }
        }
    }
}
