import UIKit
import XCTest
@testable import MeditationPlayerKit

@MainActor
final class PlayerRootResolverTests: XCTestCase {

    // MARK: - resolveKeyWindowRoot

    func testResolveKeyWindowRootReturnsNilForEmptyScenes() {
        // Injecting an empty scene list gives a deterministic nil — independent
        // of whatever the unit-test runner happens to have connected.
        XCTAssertNil(PlayerRootResolver.resolveKeyWindowRoot(in: []))
    }

    func testResolveKeyWindowRootDefaultsReadFromApplication() {
        // Smoke test the default-parameter path. We don't assert a specific
        // result because the runner's scene state is not guaranteed, but
        // calling the no-arg overload must not crash.
        _ = PlayerRootResolver.resolveKeyWindowRoot()
    }

    // MARK: - resolveActiveScene

    func testResolveActiveSceneReturnsNilForEmptyScenes() {
        XCTAssertNil(PlayerRootResolver.resolveActiveScene(in: []))
    }

    func testResolveActiveSceneDefaultsReadFromApplication() {
        // As above — exercise the default-parameter path without asserting on
        // runner-dependent scene state.
        _ = PlayerRootResolver.resolveActiveScene()
    }

    // MARK: - barHeight

    func testBarHeightSumsVisibleBandAndInset() {
        XCTAssertEqual(PlayerRootResolver.barHeight(visibleBand: 56, bottomInset: 34), 90, accuracy: 0.001)
    }

    func testBarHeightDefaultsVisibleBandTo56() {
        XCTAssertEqual(PlayerRootResolver.barHeight(bottomInset: 0), 56, accuracy: 0.001)
        XCTAssertEqual(PlayerRootResolver.barHeight(bottomInset: 34), 90, accuracy: 0.001)
    }

    func testBarHeightWithCustomBand() {
        XCTAssertEqual(PlayerRootResolver.barHeight(visibleBand: 80, bottomInset: 20), 100, accuracy: 0.001)
    }

    func testBarHeightWithZeroInset() {
        // Non-Dynamic-Island devices have no bottom inset → height == visible band.
        XCTAssertEqual(PlayerRootResolver.barHeight(bottomInset: 0), 56, accuracy: 0.001)
    }

    func testBarHeightWithNegativeInsetStillSumsLinearly() {
        // Insets are never negative in practice but the helper should remain
        // a pure linear sum — no clamping surprises.
        XCTAssertEqual(PlayerRootResolver.barHeight(visibleBand: 56, bottomInset: -10), 46, accuracy: 0.001)
    }
}
