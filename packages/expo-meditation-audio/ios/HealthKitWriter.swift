//
//  HealthKitWriter.swift
//  MeditationAudio
//
//  Writes a mindful session sample to HealthKit on natural session
//  completion. Keep simple: ask once for authorization, write on
//  finish if granted, swallow failures (HK is opt-in and best-effort).
//

import Foundation
import HealthKit
import os

@MainActor
final class HealthKitWriter {
    private static let logger = Logger(
        subsystem: "com.feelingmindful.meditation-audio",
        category: "HealthKitWriter"
    )

    private let store = HKHealthStore()

    /// What to do with a finished session for a given authorization status.
    enum Disposition: Equatable {
        case write
        /// The user has not been asked yet: keep it for after the grant.
        case keepPending
        case drop
    }

    /// The last session that finished before the user decided on access. The app asks for
    /// access only after a first meditation finishes, so without this the session that prompts
    /// the request would never be logged. Kept in memory: the request follows the finish within
    /// the same run. This is the only pending store on iOS: the app keeps no JS backlog here, so a
    /// session is never written twice.
    private(set) var pendingSession: (start: Date, end: Date, syncId: String?)?

    /// Version stamped next to the sync identifier. HealthKit replaces a sample with the same sync
    /// identifier only when the incoming version is higher, and ignores an equal one, so a repeat
    /// write of one session never adds a second sample.
    static let syncVersion = 1

    /// The sample metadata for a session id: its sync identifier and version, or none without an id.
    static func sampleMetadata(syncId: String?) -> [String: Any]? {
        guard let syncId, !syncId.isEmpty else { return nil }
        return [
            HKMetadataKeySyncIdentifier: syncId,
            HKMetadataKeySyncVersion: syncVersion,
        ]
    }

    static func disposition(for status: HKAuthorizationStatus) -> Disposition {
        switch status {
        case .sharingAuthorized: return .write
        case .notDetermined: return .keepPending
        default: return .drop
        }
    }

    static var isAvailable: Bool {
        HKHealthStore.isHealthDataAvailable()
    }

    private var mindfulType: HKCategoryType {
        HKCategoryType(.mindfulSession)
    }

    /// Requests write access to mindful-session samples. Idempotent —
    /// iOS only surfaces the system sheet on the first call per app
    /// install. Returns true when the user has granted (or previously
    /// granted) write access.
    func requestAuthorization() async -> Bool {
        guard Self.isAvailable else {
            Self.logger.debug("HealthKit not available on this device")
            return false
        }
        do {
            try await store.requestAuthorization(toShare: [mindfulType], read: [])
        } catch {
            Self.logger.error("HK requestAuthorization failed: \(error.localizedDescription)")
            return false
        }
        let status = store.authorizationStatus(for: mindfulType)
        await settlePendingSession(status)
        return status == .sharingAuthorized
    }

    /// Writes the session that finished before the grant, or forgets it once access is denied.
    private func settlePendingSession(_ status: HKAuthorizationStatus) async {
        guard let pending = pendingSession else { return }
        switch Self.disposition(for: status) {
        case .write:
            pendingSession = nil
            _ = await save(start: pending.start, end: pending.end, syncId: pending.syncId)
        case .drop:
            pendingSession = nil
        case .keepPending:
            break
        }
    }

    /// Writes a single mindful-session sample. Returns false on any
    /// failure (no auth, save error, HK unavailable). Caller decides
    /// whether to surface the failure to the user — we treat it as a
    /// silent best-effort write since the practice itself already
    /// happened.
    func writeMindfulSession(start: Date, end: Date, syncId: String? = nil) async -> Bool {
        guard Self.isAvailable else { return false }
        switch Self.disposition(for: store.authorizationStatus(for: mindfulType)) {
        case .write:
            return await save(start: start, end: end, syncId: syncId)
        case .keepPending:
            Self.logger.debug("HK not decided yet; keeping the session for after the grant")
            pendingSession = (start, end, syncId)
            return false
        case .drop:
            Self.logger.debug("HK not authorized; skip mindful-session write")
            return false
        }
    }

    private func save(start: Date, end: Date, syncId: String?) async -> Bool {
        let sample = HKCategorySample(
            type: mindfulType,
            value: HKCategoryValue.notApplicable.rawValue,
            start: start,
            end: end,
            metadata: Self.sampleMetadata(syncId: syncId)
        )
        do {
            try await store.save(sample)
            let mins = Int(end.timeIntervalSince(start) / 60)
            Self.logger.debug("HK mindful session written, \(mins, privacy: .public)m")
            return true
        } catch {
            Self.logger.error("HK save failed: \(error.localizedDescription)")
            return false
        }
    }
}
