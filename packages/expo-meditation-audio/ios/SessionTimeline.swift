//
//  SessionTimeline.swift
//  MeditationSDK
//
//  Session-relative time for a composed meditation: chunks with silence gaps between them.
//  Pure value type, no AVFoundation, so the Tuist test target covers it.
//

import Foundation

/// Where a session-relative time falls.
enum SessionSegment: Equatable {
    /// Inside chunk `index`, `offset` seconds into its audio.
    case chunk(index: Int, offset: TimeInterval)
    /// Inside the silence after chunk `afterChunk`, `elapsed` seconds into it.
    case gap(afterChunk: Int, elapsed: TimeInterval)
}

/// Maps session time to chunks and silence gaps, and back.
///
/// Each chunk owns a slot of its metadata length followed by the gap. The session total is the
/// sum of those slots, which is what JS composed its scrubber total from, and it stays fixed for
/// the whole session. A measured audio length that differs from the metadata moves the boundary
/// between the chunk's audio and the silence after it instead: shorter audio leaves more silence,
/// longer audio uses some of the gap. Positions are continuous across that boundary, so neither
/// the reported total nor the elapsed time ever jumps backwards. Only a missing metadata length
/// (0) is replaced by the measured one, and that chunk is always ahead of the playhead.
///
/// The last chunk is followed by `trailingSilence` (a single-chunk session padded to a chosen
/// length has nowhere else to put it) plus any slack its shorter audio leaves, so the session
/// always ends at `total` and the end of the session is a silence position, never the very end
/// of an audio file.
///
/// Known limit, by design: audio longer than its slot plus the gap after it cannot move the next
/// chunk, so session time holds at that boundary until the audio ends. Growing the slot would
/// change the total, and JS has no channel to learn a new total.
struct SessionTimeline: Equatable {
    private(set) var slotDurations: [TimeInterval]
    private(set) var measuredDurations: [TimeInterval?]
    let gap: TimeInterval
    let trailingSilence: TimeInterval

    init(metadataDurations: [TimeInterval], gap: TimeInterval, trailingSilence: TimeInterval = 0) {
        slotDurations = metadataDurations.map { max(0, $0) }
        measuredDurations = Array(repeating: nil, count: metadataDurations.count)
        self.gap = max(0, gap)
        self.trailingSilence = max(0, trailingSilence)
    }

    var count: Int { slotDurations.count }

    /// Session length: every chunk slot, every gap between chunks and the trailing silence.
    var total: TimeInterval {
        guard count > 0 else { return 0 }
        return slotDurations.reduce(0, +) + gap * Double(count - 1) + trailingSilence
    }

    /// Session time at which chunk `index` starts.
    func slotStart(_ index: Int) -> TimeInterval {
        let bounded = min(max(0, index), count)
        return slotDurations.prefix(bounded).reduce(0, +) + gap * Double(bounded)
    }

    /// The best known audio length of chunk `index`: measured once loaded, else metadata.
    func audioLength(_ index: Int) -> TimeInterval {
        guard slotDurations.indices.contains(index) else { return 0 }
        return measuredDurations[index] ?? slotDurations[index]
    }

    /// Records the decoded length of chunk `index`. Returns true when the session total changed,
    /// which happens only when the metadata had no length for that chunk.
    @discardableResult
    mutating func recordMeasured(_ index: Int, duration: TimeInterval) -> Bool {
        guard measuredDurations.indices.contains(index), duration > 0 else { return false }
        measuredDurations[index] = duration
        guard slotDurations[index] <= 0 else { return false }
        slotDurations[index] = duration
        return true
    }

    /// Seconds of silence actually played after chunk `index` (for the last chunk: until the end).
    func silenceAfter(_ index: Int) -> TimeInterval {
        guard index >= 0, index < count else { return 0 }
        return max(0, regionEnd(index) - audioEnd(index))
    }

    /// Session time of `segment`.
    func time(of segment: SessionSegment) -> TimeInterval {
        guard count > 0 else { return 0 }
        switch segment {
        case let .chunk(index, offset):
            let i = clampedIndex(index)
            return min(slotStart(i) + max(0, offset), regionEnd(i))
        case let .gap(afterChunk, elapsed):
            let i = clampedIndex(afterChunk)
            let silence = silenceAfter(i)
            return regionEnd(i) - silence + min(max(0, elapsed), silence)
        }
    }

    /// The segment at session time `time`, clamped to the session.
    func segment(at time: TimeInterval) -> SessionSegment {
        guard count > 0 else { return .chunk(index: 0, offset: 0) }
        let t = min(max(0, time), total)
        for i in 0 ..< count {
            if t < audioEnd(i) { return .chunk(index: i, offset: t - slotStart(i)) }
            if t < regionEnd(i) || i == count - 1 { return .gap(afterChunk: i, elapsed: t - audioEnd(i)) }
        }
        return .gap(afterChunk: count - 1, elapsed: 0) // unreachable: the loop returns at the last chunk
    }

    /// `time` as a 0...1 fraction of the session.
    func fraction(at time: TimeInterval) -> Double {
        guard total > 0 else { return 0 }
        return min(max(time / total, 0), 1)
    }

    // MARK: - Private

    private func clampedIndex(_ index: Int) -> Int {
        min(max(0, index), count - 1)
    }

    /// Where chunk `index` must give way: the next chunk's start, or the session end.
    private func regionEnd(_ index: Int) -> TimeInterval {
        index >= count - 1 ? total : slotStart(index + 1)
    }

    /// Session time at which chunk `index`'s audio ends, never past its region.
    private func audioEnd(_ index: Int) -> TimeInterval {
        min(slotStart(index) + audioLength(index), regionEnd(index))
    }
}

/// A pausable clock for one silence gap. Time comes from the caller so tests control it.
struct GapClock: Equatable {
    let length: TimeInterval
    private var accumulated: TimeInterval
    private var runningSince: TimeInterval?

    init(length: TimeInterval, elapsed: TimeInterval = 0) {
        self.length = max(0, length)
        accumulated = min(max(0, elapsed), self.length)
    }

    var isRunning: Bool { runningSince != nil }

    func elapsed(at now: TimeInterval) -> TimeInterval {
        let running = runningSince.map { max(0, now - $0) } ?? 0
        return min(accumulated + running, length)
    }

    func remaining(at now: TimeInterval) -> TimeInterval {
        length - elapsed(at: now)
    }

    func isComplete(at now: TimeInterval) -> Bool {
        elapsed(at: now) >= length
    }

    mutating func resume(at now: TimeInterval) {
        guard runningSince == nil else { return }
        runningSince = now
    }

    mutating func pause(at now: TimeInterval) {
        accumulated = elapsed(at: now)
        runningSince = nil
    }
}
