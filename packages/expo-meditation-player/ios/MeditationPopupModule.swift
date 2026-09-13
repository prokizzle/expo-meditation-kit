import ExpoModulesCore
import Foundation
import UIKit

public final class MeditationPopupModule: Module {
    public func definition() -> ModuleDefinition {
        Name("MeditationPopup")
        Events("state")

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

    /// The continuation of the mount whose presentation is still animating, if any.
    @MainActor private var pendingMount: CheckedContinuation<Void, Never>?
    /// Bumped per mount so a stale completion cannot resume a newer mount's continuation.
    @MainActor private var mountToken = 0

    @MainActor
    private func handleMount(barComponent: String, popupComponent: String) async throws {
        let bar = RNViewControllerAdapter(moduleName: barComponent)
        let popup = RNViewControllerAdapter(moduleName: popupComponent)
        // LNPopupController does not promise to call the completion of a presentation that a
        // second presentPopupBar interrupts. Settle any earlier mount now rather than leaving
        // its JS promise pending forever.
        mountToken += 1
        let token = mountToken
        pendingMount?.resume()
        pendingMount = nil
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            pendingMount = continuation
            PopupHost.present(barContent: bar, popupContent: popup) { [weak self] in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    self.sendEvent("state", ["state": "closed"])
                    // A newer mount already resumed this one; don't resume twice.
                    guard self.mountToken == token, let pending = self.pendingMount else { return }
                    self.pendingMount = nil
                    pending.resume()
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
