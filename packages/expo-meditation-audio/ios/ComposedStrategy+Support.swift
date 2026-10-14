//
//  ComposedStrategy+Support.swift
//  FeelingMindful
//
//  Error types and preview support for ComposedStrategy. Session-relative seek mapping lives
//  in SessionTimeline.
//

import Foundation

// MARK: - ComposedStrategyError

/// Errors specific to composed playback strategy.
enum ComposedStrategyError: LocalizedError {
    /// No chunks were provided for playback.
    case noChunks

    /// The chunk index is out of bounds.
    case invalidChunkIndex

    /// Failed to load a chunk.
    case chunkLoadFailed(String)

    var errorDescription: String? {
        switch self {
        case .noChunks:
            return "No audio chunks available"
        case .invalidChunkIndex:
            return "Invalid chunk index"
        case let .chunkLoadFailed(reason):
            return "Failed to load chunk: \(reason)"
        }
    }
}

// MARK: - Preview Support

#if DEBUG

    extension ComposedStrategy {
        /// Creates a mock strategy for previews and testing.
        ///
        /// - Parameter chunks: Optional custom chunks, or uses defaults.
        /// - Returns: A configured ComposedStrategy with mock audio engine.
        static func mock(chunks: [Chunk]? = nil) -> ComposedStrategy {
            let resolvedChunks = chunks ?? mockDefaultChunks
            return ComposedStrategy(
                chunks: resolvedChunks,
                audioEngineFactory: { MockAudioEngine() }
            )
        }

        private static var mockDefaultChunks: [Chunk] {
            [
                Chunk(
                    id: "intro-1",
                    meditationId: "med-1",
                    audioUrl: URL(string: "https://example.com/intro.mp3")!,
                    duration: 60,
                    themes: ["calm"],
                    order: 0,
                    function: .intro,
                    subtypeId: nil
                ),
                Chunk(
                    id: "body-1",
                    meditationId: "med-1",
                    audioUrl: URL(string: "https://example.com/body.mp3")!,
                    duration: 180,
                    themes: ["awareness"],
                    order: 1,
                    function: .body,
                    subtypeId: nil
                ),
                Chunk(
                    id: "closing-1",
                    meditationId: "med-1",
                    audioUrl: URL(string: "https://example.com/closing.mp3")!,
                    duration: 60,
                    themes: ["gratitude"],
                    order: 2,
                    function: .closing,
                    subtypeId: nil
                ),
            ]
        }
    }

#endif
