export interface PlayerMountProps {
  barComponent: string;
  playerComponent: string;
  /**
   * Android only. Space in dp to keep free below the collapsed bar, so it docks above your own
   * bottom tab bar instead of over it: pass the tab bar's full height, safe-area padding
   * included. Omit it (or pass 0) to dock at the bottom of the screen, padded for the system
   * navigation bar. Change it later with `MeditationPlayer.setBottomOffset`. Ignored on iOS,
   * where LNPopupController docks the bar to the root view controller.
   */
  bottomOffset?: number;
}

export interface Subscription {
  remove(): void;
}

export type PlayerStateHandler = (e: { state: 'hidden' | 'closed' | 'open' }) => void;
