//
//  ComposedStrategy+Transport.swift
//  MeditationSDK
//
//  Session-relative transport for ComposedStrategy: resume and suspend of whatever the playhead
//  is on, seeking across chunks and gaps, gap timing, chunk end, interruptions and remote
//  commands.
//

import Foundation

extension ComposedStrategy {
    // MARK: - Resume / Suspend

    /// Starts whatever the cursor is on. Called with the state already `.playing`.
    func resumeCursor() {
        switch cursor {
        case let .chunk(i):
            guard let current, current.index == i else {
                startLoading(i, offset: 0)
                return
            }
            resetVolumeAndScheduleFadeOut()
            current.engine.play()
            preloadNext(after: i)
        case let .gap(i, clock):
            var running = clock
            running.resume(at: services.now())
            cursor = .gap(afterChunk: i, clock: running)
            // Preload first: a gap that is already over ends inside scheduleGapTimer, and the
            // transition then awaits this preload instead of loading the chunk twice.
            preloadNext(after: i)
            scheduleGapTimer()
        case .loading:
            break // the load in flight plays when it lands
        }
    }

    /// Stops whatever the cursor is on, keeping its position.
    func suspendCursor() {
        fadeOutTimer?.invalidate()
        fadeOutTimer = nil
        switch cursor {
        case let .chunk(i):
            if current?.index == i { current?.engine.pause() }
        case let .gap(i, clock):
            var paused = clock
            paused.pause(at: services.now())
            cursor = .gap(afterChunk: i, clock: paused)
            gapTimer?.invalidate()
            gapTimer = nil
        case .loading:
            break
        }
    }

    // MARK: - Seek

    /// Moves the playhead to session time `time`, keeping play or pause.
    func seek(toTime time: TimeInterval) {
        let wasPlaying = state == .playing
        suspendCursor()
        loadTask?.cancel()
        loadTask = nil
        loadGeneration += 1
        move(to: timeline.segment(at: time))
        if wasPlaying, state == .playing { resumeCursor() }
        publishProgress()
        publishNowPlaying()
    }

    private func move(to segment: SessionSegment) {
        switch segment {
        case let .chunk(index, offset):
            if let current, current.index == index {
                place(current.engine, index: index, offset: offset)
            } else if preloaded?.index == index {
                promotePreloaded()
                if let current { place(current.engine, index: index, offset: offset) }
            } else {
                parkCurrent(ifItIs: index + 1)
                startLoading(index, offset: offset)
            }
        case let .gap(index, elapsed):
            // Chunk `index` stays loaded (back 15 into it is instant); chunk `index + 1`, if it
            // is the current engine, becomes the preloaded one for the end of the gap.
            parkCurrent(ifItIs: index + 1)
            if let current, current.index != index {
                current.engine.stop()
                self.current = nil
            }
            cursor = .gap(afterChunk: index, clock: GapClock(length: timeline.silenceAfter(index), elapsed: elapsed))
            preloadNext(after: index)
        }
    }

    // MARK: - Chunk End and Gaps

    func handleChunkFinished(_ engine: AudioEngine) {
        guard case let .chunk(i) = cursor, current?.engine === engine else { return }
        fadeOutTimer?.invalidate()
        fadeOutTimer = nil
        let silence = timeline.silenceAfter(i)
        // The last chunk ends the session unless silence follows it (a padded single chunk, or
        // audio shorter than its slot): then the session ends when that silence does.
        guard i < chunks.count - 1 || silence > 0.01 else {
            finish()
            return
        }
        cursor = .gap(afterChunk: i, clock: GapClock(length: silence))
        guard state == .playing else { return }
        resumeCursor()
        publishNowPlaying()
    }

    func scheduleGapTimer() {
        gapTimer?.invalidate()
        guard case let .gap(_, clock) = cursor else { return }
        let remaining = clock.remaining(at: services.now())
        guard remaining > 0.01 else {
            gapTimer = nil
            endGap()
            return
        }
        let timer = Timer(timeInterval: remaining, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated { self?.gapTimerFired() }
        }
        timer.tolerance = 0.02
        RunLoop.main.add(timer, forMode: .common)
        gapTimer = timer
    }

    private func gapTimerFired() {
        gapTimer = nil
        guard state == .playing, case .gap = cursor else { return }
        scheduleGapTimer() // ends the gap when complete, else waits out the remainder
    }

    private func endGap() {
        guard case let .gap(i, _) = cursor else { return }
        let next = i + 1
        guard next < chunks.count else {
            finish()
            return
        }
        if preloaded?.index == next {
            promotePreloaded()
            current?.engine.seek(to: 0)
            cursor = .chunk(next)
            if state == .playing { resumeCursor() }
        } else {
            startLoading(next, offset: 0)
        }
    }

    // MARK: - Fade

    /// Resets volume to full and schedules a fade-out near the end of the current chunk.
    func resetVolumeAndScheduleFadeOut() {
        fadeOutTimer?.invalidate()
        fadeOutTimer = nil
        guard let engine = current?.engine else { return }
        engine.setVolume(1.0)

        let length = engine.duration
        let fadeStart = max(0, length - Self.fadeOutDuration)
        guard fadeStart > 0 else { return }

        // Measured from the playhead: this also runs on resume after a pause, seek or
        // interruption, when part of the chunk has already played.
        let untilFade = fadeStart - engine.currentTime
        guard untilFade > 0 else {
            let remaining = length - engine.currentTime
            if remaining > 0 { engine.fadeVolume(to: 0, duration: remaining) }
            return
        }
        let timer = Timer(timeInterval: untilFade, repeats: false) { [weak self, weak engine] _ in
            MainActor.assumeIsolated {
                guard let self, let engine, self.current?.engine === engine else { return }
                engine.fadeVolume(to: 0, duration: Self.fadeOutDuration)
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        fadeOutTimer = timer
    }

    // MARK: - Errors

    /// A decode failure mid-chunk: reload that chunk once at the same position, then give up.
    func handleEngineError(_ engine: AudioEngine, _ error: Error) {
        if preloaded?.engine === engine {
            engine.stop()
            preloaded = nil
            return
        }
        guard let current, current.engine === engine else { return }
        let index = current.index
        guard !retriedChunks.contains(index) else {
            fail(error)
            return
        }
        retriedChunks.insert(index)
        Self.logger.warning("Chunk \(index + 1, privacy: .public) failed to decode; retrying once")
        // A failed AVAudioPlayer has reset its own position to 0: use the last position a
        // progress tick, seek or load saw, so the retry does not restart the chunk.
        let known = lastChunkPosition?.index == index ? lastChunkPosition?.offset ?? 0 : 0
        let offset = max(engine.currentTime, known)
        engine.stop()
        self.current = nil
        startLoading(index, offset: offset, attempts: 1)
    }

    // MARK: - Interruptions

    func handleAudioSessionEvent(_ event: AudioSessionEvent) {
        switch event {
        case .interruptionBegan:
            guard state == .playing else { return }
            pauseInternal()
            resumeAfterInterruption = true
        case let .interruptionEnded(shouldResume):
            let resume = shouldResume && resumeAfterInterruption
            resumeAfterInterruption = false
            // Without shouldResume the session stays configured and paused, never deactivated.
            if resume { play() }
        case .outputLost:
            pause()
        }
    }

    // MARK: - Remote Commands

    func remoteCommandHandlers() -> RemoteCommandHandlers {
        RemoteCommandHandlers(
            play: { [weak self] in
                guard let self, self.state.isInteractable else { return false }
                return self.resume()
            },
            pause: { [weak self] in
                guard let self, self.state == .playing else { return false }
                self.pause()
                return true
            },
            togglePlayPause: { [weak self] in
                guard let self, self.state.isInteractable else { return false }
                guard self.state == .playing else { return self.resume() }
                self.pause()
                return true
            },
            skip: { [weak self] seconds in
                guard let self, self.state.isInteractable else { return false }
                self.skip(by: seconds)
                return true
            },
            seek: { [weak self] position in
                guard let self, self.state.isInteractable else { return false }
                self.seek(toTime: max(0, min(position, self.duration)))
                return true
            }
        )
    }
}
