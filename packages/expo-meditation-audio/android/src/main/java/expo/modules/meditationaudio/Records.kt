package expo.modules.meditationaudio

import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** Bridges the JS `ChunkSpec` (durationMs in ms; function ∈ intro|body|rescue|closing). */
class ChunkRecord : Record {
  @Field var id: String = ""
  @Field var url: String = ""
  @Field var durationMs: Double = 0.0
  @Field var function: String = "body"
}

/** Bridges the JS `SessionMetadata`; `writeHealthKit` defaults true to match the contract. */
class MetadataRecord : Record {
  @Field var title: String = ""
  @Field var artist: String = ""
  @Field var writeHealthKit: Boolean = true

  /** The session cover (https or file URL) for the media notification; null shows no cover. */
  @Field var artworkUrl: String? = null

  /** True when JS re-prepares the loaded session after a failure: keep its start. */
  @Field var resume: Boolean = false

  /** The app's clientSessionId, written as the Health Connect record's client record id. */
  @Field var sessionId: String? = null
}
