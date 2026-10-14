import { AppState } from 'react-native';

/**
 * Whether the app is in the foreground, where a system sheet can show. Only 'background' and
 * 'inactive' count as away: an unreadable or 'unknown' state is treated as foreground, so a
 * prompt is never held back waiting for a change event that will not come.
 */
export function isAppActive(): boolean {
  try {
    const state = AppState.currentState;
    return state !== 'background' && state !== 'inactive';
  } catch {
    return true;
  }
}

/** Calls `cb` once, the next time the app comes to the foreground. */
export function onceAppActive(cb: () => void): void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    sub.remove();
    cb();
  });
}
