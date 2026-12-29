/**
 * The session-length picker's choices. The app supplies its standard lengths and its own wording;
 * the native player pads silence between chunks to reach a chosen length, never below the
 * recording (see sessionLength.ts).
 */

/** The app's wording for each choice. Spoken labels default to the visible ones. */
export interface SessionLengthLabels {
  /** The recording as it is, given its rounded length in whole minutes. */
  asRecorded: (minutes: number) => string;
  asRecordedSpoken?: (minutes: number) => string;
  /** A standard length, in minutes. */
  option: (minutes: number) => string;
  optionSpoken?: (minutes: number) => string;
}

export interface SessionLengthOption {
  /** Null plays the recording as it is. */
  minutes: number | null;
  label: string;
  accessibilityLabel: string;
}

/**
 * The recording's own length first, then each standard length longer than it, in the order given.
 * `recordedMinutes` may be fractional (a duration in seconds divided by 60), so a 12 min 20 s
 * recording is not offered 10 or 12 minutes.
 */
export function sessionLengthOptions(
  recordedMinutes: number,
  standardMinutes: readonly number[],
  labels: SessionLengthLabels,
): SessionLengthOption[] {
  const rounded = Math.max(1, Math.round(recordedMinutes));
  const asRecordedSpoken = labels.asRecordedSpoken ?? labels.asRecorded;
  const optionSpoken = labels.optionSpoken ?? labels.option;
  return [
    { minutes: null, label: labels.asRecorded(rounded), accessibilityLabel: asRecordedSpoken(rounded) },
    ...standardMinutes
      .filter((minutes) => minutes > recordedMinutes)
      .map((minutes) => ({ minutes, label: labels.option(minutes), accessibilityLabel: optionSpoken(minutes) })),
  ];
}

/**
 * A default length one step shorter (-1) or longer (+1) through as recorded (null), then each of
 * `standardMinutes`, held at either end. A length not in the list counts as as recorded.
 */
export function stepSessionDefault(
  current: number | null,
  direction: -1 | 1,
  standardMinutes: readonly number[],
): number | null {
  const steps: readonly (number | null)[] = [null, ...standardMinutes];
  const at = Math.max(0, steps.indexOf(current));
  const next = Math.min(steps.length - 1, Math.max(0, at + direction));
  return steps[next];
}
