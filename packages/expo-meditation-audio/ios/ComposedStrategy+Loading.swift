//
//  ComposedStrategy+Loading.swift
//  MeditationSDK
//
//  Chunk loading for ComposedStrategy: loads with one retry, preloading the next chunk while
//  the current one plays, and handing engines between the current and preloaded slots.
//

import Foundation

extension ComposedStrategy {
    // MARK: - Loading

    /// Creates and loads an engine for chunk `index`, trying up to `attempts` times.
    /// `isCurrent` lets a superseded load stop retrying.
    func loadEngine(
        index: Int,
        attempts: Int,
        isCurrent: @escaping () -> Bool
    ) async throws -> AudioEngine {
        guard chunks.indices.contains(index) else { throw ComposedStrategyError.invalidChunkIndex }
        var lastError: Error = ComposedStrategyError.chunkLoadFailed("no attempt made")
        for attempt in 1 ... max(1, attempts) {
            let engine = audioEngineFactory()
            do {
                try await engine.load(url: chunks[index].audioUrl)
                recordMeasured(index, duration: engine.duration)
                // A later preload of this chunk (after a seek back) is wanted again.
                failedPreloads.remove(index)
                return engine
            } catch {
                engine.stop()
                lastError = error
                guard isCurrent(), !Task.isCancelled else { throw CancellationError() }
                if attempt < attempts {
                    Self.logger.warning("Chunk \(index + 1, privacy: .public) failed to load; retrying once")
                }
            }
        }
        throw lastError
    }

    /// Loads chunk `index` and moves the playhead onto it at `offset`, playing if the state is
    /// `.playing`. A preload already in flight for it is awaited instead of starting another.
    /// `attempts` nil means: one attempt if its preload already failed (this is the retry),
    /// otherwise two.
    func startLoading(_ index: Int, offset: TimeInterval, attempts: Int? = nil) {
        loadTask?.cancel()
        loadGeneration += 1
        let generation = loadGeneration
        cursor = .loading(index, offset: offset)
        publishNowPlaying() // rate 0 until the load lands

        loadTask = Task { @MainActor [weak self] in
            guard let self else { return }
            if self.preloadingIndex == index, let pending = self.preloadTask {
                await pending.value
            }
            guard generation == self.loadGeneration else { return }
            do {
                let engine: AudioEngine
                if self.preloaded?.index == index, let ready = self.preloaded {
                    self.preloaded = nil
                    engine = ready.engine
                } else {
                    let tries = attempts ?? (self.failedPreloads.contains(index) ? 1 : 2)
                    engine = try await self.loadEngine(index: index, attempts: tries) { [weak self] in
                        self?.loadGeneration == generation
                    }
                }
                guard generation == self.loadGeneration else {
                    engine.stop()
                    return
                }
                self.adopt(engine, index: index)
                self.place(engine, index: index, offset: offset)
                if self.state == .playing { self.resumeCursor() }
                self.publishProgress()
                self.publishNowPlaying()
            } catch {
                guard generation == self.loadGeneration, !(error is CancellationError) else { return }
                self.fail(error)
            }
        }
    }

    // MARK: - Preloading

    /// Loads chunk `index + 1` in the background so its transition has no dead air, and warms
    /// the encrypted cache for the chunk after it.
    func preloadNext(after index: Int) {
        let next = index + 1
        guard next < chunks.count else { return }
        guard preloaded?.index != next, current?.index != next, preloadingIndex != next else { return }
        guard !failedPreloads.contains(next) else { return } // the transition retries it

        preloadTask?.cancel()
        preloaded?.engine.stop()
        preloaded = nil
        preloadingIndex = next
        let generation = sessionGeneration

        preloadTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let stillWanted = { [weak self] in
                self?.sessionGeneration == generation && self?.preloadingIndex == next
            }
            do {
                let engine = try await self.loadEngine(index: next, attempts: 1, isCurrent: stillWanted)
                guard stillWanted() else {
                    engine.stop()
                    return
                }
                if let old = self.preloaded?.engine, old !== engine { old.stop() }
                self.preloaded = LoadedChunk(index: next, engine: engine)
                self.wireCallbacks(engine)
            } catch {
                if stillWanted(), !(error is CancellationError) {
                    self.failedPreloads.insert(next)
                    Self.logger.warning("Preload of chunk \(next + 1, privacy: .public) failed; retrying at the transition")
                }
            }
            if self.preloadingIndex == next { self.preloadingIndex = nil }
        }

        let ahead = next + 1
        if ahead < chunks.count {
            let url = chunks[ahead].audioUrl
            let prefetch = services.prefetch
            // One prefetch at a time: a newer target (after a seek) replaces an older one, and
            // stop, finish and prepare cancel it (cancelTasks).
            prefetchTask?.cancel()
            prefetchTask = Task { await prefetch(url) }
        }
    }

    // MARK: - Engine Slots

    /// Puts the playhead `offset` into chunk `index`, whose engine is `engine`. An offset at (or
    /// within `chunkEndTolerance` of) the audio's real end goes to the silence after the chunk
    /// instead: playing from the very end of a file may never report finishing, which would
    /// leave the session playing nothing forever. That silence ends the session after the last
    /// chunk.
    func place(_ engine: AudioEngine, index: Int, offset: TimeInterval) {
        guard offset >= engine.duration - Self.chunkEndTolerance else {
            engine.seek(to: offset)
            cursor = .chunk(index)
            return
        }
        engine.pause()
        let overshoot = max(0, offset - timeline.audioLength(index))
        cursor = .gap(afterChunk: index, clock: GapClock(length: timeline.silenceAfter(index), elapsed: overshoot))
    }

    /// Makes `engine` the current chunk's engine, stopping the one it replaces.
    func adopt(_ engine: AudioEngine, index: Int) {
        if let old = current?.engine, old !== engine { old.stop() }
        current = LoadedChunk(index: index, engine: engine)
        wireCallbacks(engine)
    }

    /// Moves the preloaded engine into the current slot.
    func promotePreloaded() {
        guard let ready = preloaded else { return }
        preloaded = nil
        adopt(ready.engine, index: ready.index)
    }

    /// Keeps the current engine as the preloaded one when it is chunk `index`: seeking back
    /// from the start of a chunk then needs no reload when the gap ends.
    func parkCurrent(ifItIs index: Int) {
        guard let parked = current, parked.index == index else { return }
        // The parked engine takes the preloaded slot; a preload still in flight must not.
        preloadTask?.cancel()
        preloadTask = nil
        preloadingIndex = nil
        parked.engine.pause()
        parked.engine.seek(to: 0)
        if let old = preloaded?.engine, old !== parked.engine { old.stop() }
        preloaded = parked
        current = nil
    }

    func wireCallbacks(_ engine: AudioEngine) {
        engine.onPlaybackFinished = { [weak self, weak engine] in
            runOnMain {
                guard let self, let engine else { return }
                self.handleChunkFinished(engine)
            }
        }
        engine.onPlaybackError = { [weak self, weak engine] error in
            runOnMain {
                guard let self, let engine else { return }
                self.handleEngineError(engine, error)
            }
        }
    }
}
