import ProjectDescription

let project = Project(
    name: "MeditationAudioKit",
    targets: [
        .target(
            name: "MeditationAudioKit",
            destinations: .iOS,
            product: .framework,
            bundleId: "com.feelingmindful.meditationaudio.kit",
            deploymentTargets: .iOS("17.0"),
            infoPlist: .default,
            sources: [
                "ios/AmbientPlayer.swift",
                "ios/AudioCacheKey.swift",
                "ios/AudioEngine.swift",
                "ios/AudioEngine+Mock.swift",
                "ios/AudioEngine+Protocol.swift",
                "ios/Chunk.swift",
                "ios/DecryptedAudioFiles.swift",
                "ios/ComposedStrategy.swift",
                "ios/ComposedStrategy+Loading.swift",
                "ios/ComposedStrategy+Support.swift",
                "ios/ComposedStrategy+Transport.swift",
                "ios/EncryptedAudioCache.swift",
                "ios/HealthKitWriter.swift",
                "ios/MeditationAudioSession.swift",
                "ios/MeditationAudioWireFormat.swift",
                "ios/NowPlayingArtwork.swift",
                "ios/PlaybackSessionServices.swift",
                "ios/PlaybackStrategy.swift",
                "ios/SessionNowPlaying.swift",
                "ios/SessionRemoteCommands.swift",
                "ios/SessionTimeline.swift",
                "ios/SharedInFlightWork.swift",
                "ios/SilenceKeepAlive.swift",
            ],
            dependencies: [
                .sdk(name: "AVFoundation", type: .framework),
                .sdk(name: "MediaPlayer", type: .framework),
                .sdk(name: "HealthKit", type: .framework),
            ],
            settings: .settings(
                base: [
                    "SWIFT_VERSION": "5.9",
                    "ENABLE_TESTABILITY": "YES",
                    "GENERATE_INFOPLIST_FILE": "YES",
                ]
            )
        ),
        .target(
            name: "MeditationAudioKitTests",
            destinations: .iOS,
            product: .unitTests,
            bundleId: "com.feelingmindful.meditationaudio.kit.tests",
            deploymentTargets: .iOS("17.0"),
            infoPlist: .default,
            sources: ["Tests/**"],
            dependencies: [
                .target(name: "MeditationAudioKit"),
            ],
            settings: .settings(
                base: [
                    "SWIFT_VERSION": "5.9",
                    "GENERATE_INFOPLIST_FILE": "YES",
                ]
            )
        ),
    ]
)
