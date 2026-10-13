@testable import MeditationAudioKit
import XCTest

/// Mirrors the Kotlin AudioCacheKeyTest for cross-platform parity (SAT-128).
final class AudioCacheKeyTests: XCTestCase {
    private let signedA = URL(string: "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/0.mp3?token=aaa")!
    private let signedB = URL(string: "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/0.mp3?token=bbb")!

    func testSignedSupabaseURLIdentityDropsTheQuery() {
        XCTAssertEqual(
            AudioCacheKey.identity(for: signedA),
            "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/0.mp3"
        )
    }

    func testSameObjectSignedTwiceSharesOneKey() {
        XCTAssertEqual(AudioCacheKey.key(for: signedA), AudioCacheKey.key(for: signedB))
    }

    func testDifferentSignedObjectsKeepDifferentKeys() {
        let other = URL(string: "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/1.mp3?token=aaa")!
        XCTAssertNotEqual(AudioCacheKey.key(for: signedA), AudioCacheKey.key(for: other))
    }

    func testOtherHostsKeepTheFullURL() {
        // A Firebase download URL's token names the object, so it stays in the key.
        let a = URL(string: "https://firebasestorage.googleapis.com/v0/b/x/o/a.mp3?alt=media&token=1")!
        let b = URL(string: "https://firebasestorage.googleapis.com/v0/b/x/o/a.mp3?alt=media&token=2")!
        XCTAssertEqual(AudioCacheKey.identity(for: a), a.absoluteString)
        XCTAssertNotEqual(AudioCacheKey.key(for: a), AudioCacheKey.key(for: b))
    }

    func testPublicSupabaseObjectKeepsTheFullURL() {
        let url = URL(string: "https://abc.supabase.co/storage/v1/object/public/bucket/a.mp3?v=2")!
        XCTAssertEqual(AudioCacheKey.identity(for: url), url.absoluteString)
    }

    func testKeyIsSha256HexOfIdentity() {
        let key = AudioCacheKey.key(for: signedA)
        XCTAssertEqual(key.count, 64)
        XCTAssertTrue(key.allSatisfy(\.isHexDigit))
    }

    func testSuccessfulHTTPResponsePasses() throws {
        try AudioCacheKey.validateDownload(response: httpResponse(status: 200))
        try AudioCacheKey.validateDownload(response: httpResponse(status: 206))
    }

    func testHTTPErrorResponseThrowsWithStatusOnly() {
        XCTAssertThrowsError(try AudioCacheKey.validateDownload(response: httpResponse(status: 403))) { error in
            XCTAssertEqual(error as? AudioCacheKey.DownloadError, .httpStatus(403))
            // The message reaches Sentry; it names the status, never the signed URL.
            XCTAssertEqual(error.localizedDescription, "Audio download failed: HTTP 403")
        }
    }

    func testNonHTTPResponsePasses() throws {
        let response = URLResponse(url: signedA, mimeType: nil, expectedContentLength: 0, textEncodingName: nil)
        try AudioCacheKey.validateDownload(response: response)
    }

    private func httpResponse(status: Int) -> HTTPURLResponse {
        HTTPURLResponse(url: signedA, statusCode: status, httpVersion: nil, headerFields: nil)!
    }
}
