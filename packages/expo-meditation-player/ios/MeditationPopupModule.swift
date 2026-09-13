import ExpoModulesCore
import Foundation
import UIKit

public final class MeditationPopupModule: Module {
    public func definition() -> ModuleDefinition {
        Name("MeditationPopup")
        Events("state")

        // Bridge teardown can destroy the module while a mount is still animating. Settle it
        // so its JS promise doesn't hang on a completion that may never arrive.
        OnDestroy {
            self.runOnMain {
                self.pendingMount?.resume()
                self.pendingMount = nil
            }
        }

        AsyncFunction("mount") { (barComponent: String, popupComponent: String) in
            try await self.handleMount(barComponent: barComponent, popupComponent: popupComponent)
        }

        Function("dismiss") {
            self.runOnMain {
                PopupHost.dismiss { [weak self] in self?.sendEvent("state", ["state": "hidden"]) }
            }
        }

        Function("open") {
            self.runOnMain {
                PopupHost.open { [weak self] in self?.sendEvent("state", ["state": "open"]) }
            }
        }

        Function("close") {
            self.runOnMain {
                PopupHost.close { [weak self] in self?.sendEvent("state", ["state": "closed"]) }
            }
        }

        Function("setProgress") { (fraction: Double) in
            self.runOnMain { PopupHost.setProgress(fraction) }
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
    private func handleMount(barComponent: String, popupComponent: String) async throws {
        let bar = RNViewControllerAdapter(moduleName: barComponent)
        let popup = RNViewControllerAdapter(moduleName: popupComponent)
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
            PopupHost.present(barContent: bar, popupContent: popup) { [weak self] in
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
