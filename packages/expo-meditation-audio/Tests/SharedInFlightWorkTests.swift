import XCTest
@testable import MeditationAudioKit

/// Counts how many times the shared work actually started.
private actor StartCounter {
    private(set) var starts = 0
    func increment() { starts += 1 }
}

final class SharedInFlightWorkTests: XCTestCase {

    /// Like a download: a stretch that does not react to cancellation, then a cancellation check
    /// before the write.
    private func downloadLike(_ counter: StartCounter) -> @Sendable () async throws -> Void {
        {
            await counter.increment()
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                DispatchQueue.global().asyncAfter(deadline: .now() + 0.15) { done.resume() }
            }
            try Task.checkCancellation()
        }
    }

    private func waitUntil(_ condition: @escaping () async -> Bool) async {
        for _ in 0..<400 where !(await condition()) {
            try? await Task.sleep(for: .milliseconds(5))
        }
    }

    func testConcurrentCallersShareOneRun() async throws {
        let work = SharedInFlightWork()
        let counter = StartCounter()
        async let first: Void = work.run(key: "k", operation: downloadLike(counter))
        async let second: Void = work.run(key: "k", operation: downloadLike(counter))
        _ = try await (first, second)
        let starts = await counter.starts
        XCTAssertEqual(starts, 1)
        let inFlight = await work.isInFlight("k")
        XCTAssertFalse(inFlight)
    }

    func testCancellingOneWaiterNeverFailsAnotherThatJoined() async throws {
        let work = SharedInFlightWork()
        let counter = StartCounter()
        let prefetch = Task { try await work.run(key: "k", operation: downloadLike(counter)) }
        await waitUntil { await work.activeWaiters("k") == 1 }
        let load = Task { try await work.run(key: "k", operation: downloadLike(counter)) }
        await waitUntil { await work.activeWaiters("k") == 2 }
        prefetch.cancel()
        await waitUntil { await work.activeWaiters("k") == 1 }
        // The load joined the same run, which keeps going for it.
        try await load.value
        let starts = await counter.starts
        XCTAssertEqual(starts, 1)
    }

    func testALoadAfterTheOnlyWaiterCancelledStartsAFreshRun() async throws {
        let work = SharedInFlightWork()
        let counter = StartCounter()
        let prefetch = Task { try await work.run(key: "k", operation: downloadLike(counter)) }
        await waitUntil { await work.activeWaiters("k") == 1 }
        prefetch.cancel()
        // The cancelled run leaves the map as soon as its last waiter withdraws, while its task
        // is still winding down.
        await waitUntil { !(await work.isInFlight("k")) }
        let inFlight = await work.isInFlight("k")
        XCTAssertFalse(inFlight)
        // A load right after the cancel starts its own run instead of joining the cancelled one.
        try await work.run(key: "k", operation: downloadLike(counter))
        let starts = await counter.starts
        XCTAssertEqual(starts, 2)
        do {
            try await prefetch.value
            XCTFail("the cancelled prefetch should not complete")
        } catch {
            XCTAssertTrue(error is CancellationError)
        }
    }
}
