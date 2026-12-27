import ExpoModulesCore
import Foundation
import UIKit

public final class MeditationPlayerModule: Module {
    public func definition() -> ModuleDefinition {
        Name("MeditationPlayer")
        Events("state")

        // Bridge teardown can destroy the module while a mount is still animating. Settle it
        // so its JS promise doesn't hang on a completion that may never arrive.
        OnDestroy {
            self.runOnMain {
                self.pendingMount?.resume()
                self.pendingMount = nil
            }
        }

        AsyncFunction("mount") { (barComponent: String, playerComponent: String) in
            try await self.handleMount(barComponent: barComponent, playerComponent: playerComponent)
        }

        Function("dismiss") {
            self.runOnMain {
                PlayerHost.dismiss { [weak self] in self?.sendEvent("state", ["state": "hidden"]) }
            }
        }

        Function("open") {
            self.runOnMain {
                PlayerHost.open { [weak self] in self?.sendEvent("state", ["state": "open"]) }
            }
        }

        Function("close") {
            self.runOnMain {
                PlayerHost.close { [weak self] in self?.sendEvent("state", ["state": "closed"]) }
            }
        }

        Function("setProgress") { (fraction: Double) in
            self.runOnMain { PlayerHost.setProgress(fraction) }
        }
    }

    /// Resumes a mount's continuation at most once, from whichever settles it first: the
    /// presentation's completion, a newer mount, or module teardown.
    @MainActor
    private final class MountWaiter {
        private var continuation: CheckedContinuation<Void, Never>?

        init(_ continuation: CheckedContinuation<Void, Never>) {
            self.continuation = continuation
        }

        func resume() {
            continuation?.resume()
            continuation = nil
        }
    }

    /// The mount whose presentation is still animating, if any.
    @MainActor private var pendingMount: MountWaiter?

    @MainActor
    private func handleMount(barComponent: String, playerComponent: String) async throws {
        let bar = RNViewControllerAdapter(moduleName: barComponent)
        let player = RNViewControllerAdapter(moduleName: playerComponent)
        // LNPopupController does not promise to call the completion of a presentation that a
        // second presentPopupBar interrupts. Settle any earlier mount now rather than leaving
        // its JS promise pending forever.
        pendingMount?.resume()
        pendingMount = nil
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            let waiter = MountWaiter(continuation)
            pendingMount = waiter
            // The completion holds the waiter strongly and self weakly: even if the module is
            // deallocated mid-animation, the continuation is still resumed.
            PlayerHost.present(barContent: bar, playerContent: player) { [weak self] in
                MainActor.assumeIsolated {
                    if let self {
                        self.sendEvent("state", ["state": "closed"])
                        if self.pendingMount === waiter { self.pendingMount = nil }
                    }
                    waiter.resume()
                }
            }
        }
    }

    private func runOnMain(_ work: @escaping @MainActor () -> Void) {
        if Thread.isMainThread {
            MainActor.assumeIsolated(work)
        } else {
            DispatchQueue.main.sync { MainActor.assumeIsolated(work) }
        }
    }
}
