import ProjectDescription

let project = Project(
    name: "MeditationPlayerKit",
    targets: [
        .target(
            name: "MeditationPlayerKit",
            destinations: .iOS,
            product: .framework,
            bundleId: "dev.prokizzle.meditationplayer.kit",
            deploymentTargets: .iOS("17.0"),
            infoPlist: .default,
            sources: [
                "ios/PlayerRootResolver.swift",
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
            name: "MeditationPlayerKitTests",
            destinations: .iOS,
            product: .unitTests,
            bundleId: "dev.prokizzle.meditationplayer.kit.tests",
            deploymentTargets: .iOS("17.0"),
            infoPlist: .default,
            sources: ["Tests/**"],
            dependencies: [
                .target(name: "MeditationPlayerKit"),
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
