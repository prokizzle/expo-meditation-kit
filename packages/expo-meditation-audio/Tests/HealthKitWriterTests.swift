import HealthKit
import XCTest
@testable import MeditationAudioKit

@MainActor
final class HealthKitWriterTests: XCTestCase {

    func testIsAvailableReturnsBoolWithoutCrashing() {
        // On simulator this is typically false; on device typically true.
        // We just exercise the branch so it counts as covered.
        _ = HealthKitWriter.isAvailable
    }

    func testWriteWithoutAuthorizationReturnsFalse() async {
        let writer = HealthKitWriter()
        let start = Date()
        let end = start.addingTimeInterval(60)
        let result = await writer.writeMindfulSession(start: start, end: end)
        // No entitlement in test bundle → either unavailable or unauthorized → false.
        XCTAssertFalse(result)
    }

    // MARK: - A session finished before the grant

    func testFinishedSessionIsKeptUntilTheUserDecides() {
        XCTAssertEqual(HealthKitWriter.disposition(for: .notDetermined), .keepPending)
        XCTAssertEqual(HealthKitWriter.disposition(for: .sharingAuthorized), .write)
        XCTAssertEqual(HealthKitWriter.disposition(for: .sharingDenied), .drop)
    }

    func testUnauthorizedWriteKeepsTheSessionForAfterTheGrant() async {
        let writer = HealthKitWriter()
        let start = Date(timeIntervalSince1970: 1_000)
        let end = start.addingTimeInterval(600)
        _ = await writer.writeMindfulSession(start: start, end: end, syncId: "client-1")
        if HealthKitWriter.isAvailable {
            // The test bundle has no entitlement, so the status is never authorized here.
            XCTAssertNotNil(writer.pendingSession)
            XCTAssertEqual(writer.pendingSession?.syncId, "client-1")
        } else {
            XCTAssertNil(writer.pendingSession)
        }
    }

    // MARK: - Sync identifier

    func testSampleMetadataCarriesTheSessionIdAsSyncIdentifierWithAVersion() throws {
        let metadata = try XCTUnwrap(HealthKitWriter.sampleMetadata(syncId: "client-1"))
        XCTAssertEqual(metadata[HKMetadataKeySyncIdentifier] as? String, "client-1")
        XCTAssertEqual(metadata[HKMetadataKeySyncVersion] as? Int, HealthKitWriter.syncVersion)
    }

    func testSampleMetadataIsAbsentWithoutASessionId() {
        XCTAssertNil(HealthKitWriter.sampleMetadata(syncId: nil))
        XCTAssertNil(HealthKitWriter.sampleMetadata(syncId: ""))
    }
}
