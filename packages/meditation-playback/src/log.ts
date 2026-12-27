// Playback debug logger: a breadcrumb through the injected reporter, so production issue reports
// keep the trail, plus the console in dev builds only.
//
// Breadcrumbs were being duplicated against raw console.log calls at every catch site; this
// collapses both into one call so instrumentation can't drift.
import type { PlaybackReporter } from './deps';

type Level = 'debug' | 'info' | 'error';

export type PlaybackLog = (level: Level, message: string, data?: Record<string, unknown>) => void;

// React Native defines __DEV__; elsewhere (Node, tests) it is absent and counts as a release build.
declare const __DEV__: boolean | undefined;

function isDev(): boolean {
  return typeof __DEV__ !== 'undefined' && !!__DEV__;
}

export function createPlaybackLog(reporter?: PlaybackReporter): PlaybackLog {
  return (level, message, data) => {
    try {
      reporter?.breadcrumb(level, message, data);
    } catch {
      // A failing reporter must never break playback.
    }
    if (isDev()) {
      const prefix = `[playback] ${message}`;
      if (level === 'error') console.error(prefix, data ?? '');
      else console.log(prefix, data ?? '');
    }
  };
}
