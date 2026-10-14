//
//  SharedInFlightWork.swift
//  MeditationAudio
//
//  One run of a piece of work per key, shared by every caller that asks for it while it runs.
//

import Foundation

/// Shares one in-flight run per key. A prefetch and a load of the same chunk wait on one download.
///
/// Cancelling a caller only withdraws that caller. The shared run is cancelled once no caller
/// still waits on it, and at that moment it also leaves the in-flight map, so a caller that comes
/// afterwards starts a fresh run instead of joining one that is already cancelled.
actor SharedInFlightWork {
    private final class Run: @unchecked Sendable {
        // Mutated only on the actor.
        let id: UUID
        let task: Task<Void, Error>
        var activeWaiters = 0

        init(id: UUID, task: Task<Void, Error>) {
            self.id = id
            self.task = task
        }
    }

    private var runs: [String: Run] = [:]

    /// Runs `operation` for `key`, or joins the run already in flight for it.
    func run(key: String, operation: @escaping @Sendable () async throws -> Void) async throws {
        let run = runs[key] ?? start(key: key, operation: operation)
        run.activeWaiters += 1
        try await withTaskCancellationHandler {
            try await run.task.value
        } onCancel: {
            Task { await self.waiterCancelled(run, key: key) }
        }
    }

    /// Whether a run for `key` is in flight (for tests).
    func isInFlight(_ key: String) -> Bool {
        runs[key] != nil
    }

    /// How many callers still wait on the run for `key` (for tests).
    func activeWaiters(_ key: String) -> Int {
        runs[key]?.activeWaiters ?? 0
    }

    private func start(key: String, operation: @escaping @Sendable () async throws -> Void) -> Run {
        let id = UUID()
        let task = Task {
            defer { self.finish(key: key, id: id) }
            try await operation()
        }
        let run = Run(id: id, task: task)
        runs[key] = run
        return run
    }

    /// Removes the entry only when it is still this run: a cancelled run may finish after a newer
    /// run for the same key has started.
    private func finish(key: String, id: UUID) {
        if runs[key]?.id == id { runs[key] = nil }
    }

    private func waiterCancelled(_ run: Run, key: String) {
        run.activeWaiters -= 1
        guard run.activeWaiters <= 0 else { return }
        finish(key: key, id: run.id)
        run.task.cancel()
    }
}
