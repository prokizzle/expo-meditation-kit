import CryptoKit
import XCTest
@testable import MeditationAudioKit

final class EncryptedAudioCacheTests: XCTestCase {

    func testCacheKeyIsDeterministic() {
        let cache = EncryptedAudioCache.shared
        let url = URL(string: "https://example.com/audio.mp3")!
        let k1 = cache.cacheKey(for: url)
        let k2 = cache.cacheKey(for: url)
        XCTAssertEqual(k1, k2)
    }

    func testCacheKeyIsSha256HexLength() {
        let cache = EncryptedAudioCache.shared
        let url = URL(string: "https://example.com/audio.mp3")!
        let k = cache.cacheKey(for: url)
        XCTAssertEqual(k.count, 64) // SHA-256 = 32 bytes → 64 hex chars
        XCTAssertTrue(k.allSatisfy { $0.isHexDigit })
    }

    func testCacheKeyDiffersForDifferentURLs() {
        let cache = EncryptedAudioCache.shared
        let k1 = cache.cacheKey(for: URL(string: "https://example.com/a.mp3")!)
        let k2 = cache.cacheKey(for: URL(string: "https://example.com/b.mp3")!)
        XCTAssertNotEqual(k1, k2)
    }

    func testCacheKeyMatchesIndependentSHA256OfURLString() {
        let cache = EncryptedAudioCache.shared
        let url = URL(string: "https://example.com/audio.mp3")!
        let expected = SHA256.hash(data: Data(url.absoluteString.utf8))
            .compactMap { String(format: "%02x", $0) }
            .joined()
        XCTAssertEqual(cache.cacheKey(for: url), expected)
    }

    func testEncryptionFailedErrorMessage() {
        XCTAssertEqual(
            EncryptedAudioCache.CacheError.encryptionFailed.errorDescription,
            "Failed to encrypt audio content"
        )
    }

    func testDecryptionFailedErrorMessage() {
        XCTAssertEqual(
            EncryptedAudioCache.CacheError.decryptionFailed.errorDescription,
            "Failed to decrypt audio content"
        )
    }

    func testKeychainErrorMessageIncludesStatus() {
        let status: OSStatus = -25_300 // errSecItemNotFound
        XCTAssertEqual(
            EncryptedAudioCache.CacheError.keychainError(status).errorDescription,
            "Keychain error: -25300"
        )
    }

    // MARK: - File protection

    func testCacheFilesAreReadableWhileLockedAfterFirstUnlock() {
        XCTAssertEqual(EncryptedAudioCache.fileProtection, .completeUntilFirstUserAuthentication)
    }

    func testOnlyCompleteProtectionNeedsMigration() {
        XCTAssertTrue(EncryptedAudioCache.needsProtectionMigration(.complete))
        XCTAssertFalse(EncryptedAudioCache.needsProtectionMigration(.completeUntilFirstUserAuthentication))
        XCTAssertFalse(EncryptedAudioCache.needsProtectionMigration(.none))
        XCTAssertFalse(EncryptedAudioCache.needsProtectionMigration(nil))
    }

    func testLockedReadErrorsAreRecognised() {
        let cocoa = NSError(domain: NSCocoaErrorDomain, code: NSFileReadNoPermissionError)
        let posix = NSError(domain: NSPOSIXErrorDomain, code: Int(EPERM))
        let missing = NSError(domain: NSCocoaErrorDomain, code: NSFileReadNoSuchFileError)
        XCTAssertTrue(EncryptedAudioCache.isProtectedDataUnavailable(cocoa))
        XCTAssertTrue(EncryptedAudioCache.isProtectedDataUnavailable(posix))
        XCTAssertFalse(EncryptedAudioCache.isProtectedDataUnavailable(missing))
    }

    // MARK: - One download per chunk

    func testConcurrentPrefetchesOfOneChunkDownloadOnce() async {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [SlowAudioProtocol.self]
        let cache = EncryptedAudioCache(urlSession: URLSession(configuration: config))
        let url = URL(string: "https://example.com/dedupe-\(UUID().uuidString).mp3")!
        SlowAudioProtocol.reset()
        async let first: Void = cache.prefetch(url)
        async let second: Void = cache.prefetch(url)
        _ = await (first, second)
        XCTAssertEqual(SlowAudioProtocol.requestCount, 1)
        await cache.invalidate(url)
    }

    // MARK: - Undecryptable entries

    private func stubbedSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [SlowAudioProtocol.self]
        return URLSession(configuration: config)
    }

    func testCacheHitWithTheSameKeyDoesNotDownloadAgain() async throws {
        let session = stubbedSession()
        let key = SymmetricKey(size: .bits256)
        let cache = EncryptedAudioCache(urlSession: session, encryptionKey: { key })
        let url = URL(string: "https://example.com/same-key-\(UUID().uuidString).mp3")!
        SlowAudioProtocol.reset()

        _ = try await cache.getPlayableURL(for: url)
        let playable = try await cache.getPlayableURL(for: url)

        XCTAssertEqual(SlowAudioProtocol.requestCount, 1)
        XCTAssertEqual(try Data(contentsOf: playable), Data(repeating: 7, count: 64))
        await cache.invalidate(url)
    }

    func testEntryWrittenWithAnotherKeyIsDeletedAndDownloadedAgain() async throws {
        let session = stubbedSession()
        let keyA = SymmetricKey(size: .bits256)
        let keyB = SymmetricKey(size: .bits256)
        let writer = EncryptedAudioCache(urlSession: session, encryptionKey: { keyA })
        let reader = EncryptedAudioCache(urlSession: session, encryptionKey: { keyB })
        let url = URL(string: "https://example.com/other-key-\(UUID().uuidString).mp3")!
        SlowAudioProtocol.reset()

        await writer.prefetch(url)
        XCTAssertEqual(SlowAudioProtocol.requestCount, 1)

        let playable = try await reader.getPlayableURL(for: url)

        XCTAssertEqual(SlowAudioProtocol.requestCount, 2)
        XCTAssertEqual(try Data(contentsOf: playable), Data(repeating: 7, count: 64))
        // The entry now carries key B, so the next load is a plain cache hit.
        _ = try await reader.getPlayableURL(for: url)
        XCTAssertEqual(SlowAudioProtocol.requestCount, 2)
        await reader.invalidate(url)
    }
}

/// Answers every request with a few bytes after a short delay, counting requests.
final class SlowAudioProtocol: URLProtocol {
    private static let lock = NSLock()
    private static var count = 0

    static var requestCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return count
    }

    static func reset() {
        lock.lock()
        count = 0
        lock.unlock()
    }

    override class func canInit(with _: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.lock.lock()
        Self.count += 1
        Self.lock.unlock()
        let url = request.url!
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.2) { [weak self] in
            guard let self else { return }
            let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!
            self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            self.client?.urlProtocol(self, didLoad: Data(repeating: 7, count: 64))
            self.client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}
}
