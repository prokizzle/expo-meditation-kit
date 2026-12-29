import { type SessionLengthLabels, sessionLengthOptions, stepSessionDefault } from './index';

const STANDARD = [10, 15, 20, 30] as const;

const labels: SessionLengthLabels = {
  asRecorded: (m) => `Recording, ${m}m`,
  asRecordedSpoken: (m) => `Recording, ${m} minutes`,
  option: (m) => `${m}m`,
  optionSpoken: (m) => `${m} minutes`,
};

describe('sessionLengthOptions', () => {
  it('offers each standard length longer than the recording, after the recording itself', () => {
    expect(sessionLengthOptions(8, STANDARD, labels).map((o) => o.minutes)).toEqual([null, 10, 15, 20, 30]);
    expect(sessionLengthOptions(12 + 20 / 60, STANDARD, labels).map((o) => o.minutes)).toEqual([null, 15, 20, 30]);
    expect(sessionLengthOptions(15, STANDARD, labels).map((o) => o.minutes)).toEqual([null, 20, 30]);
    expect(sessionLengthOptions(40, STANDARD, labels).map((o) => o.minutes)).toEqual([null]);
  });

  it('labels the recording with its rounded length, at least one minute, then each option', () => {
    const [asRecorded, first] = sessionLengthOptions(8 + 10 / 60, STANDARD, labels);
    expect(asRecorded).toEqual({ minutes: null, label: 'Recording, 8m', accessibilityLabel: 'Recording, 8 minutes' });
    expect(first).toEqual({ minutes: 10, label: '10m', accessibilityLabel: '10 minutes' });
    expect(sessionLengthOptions(0.2, STANDARD, labels)[0].label).toBe('Recording, 1m');
  });

  it('uses the visible label as the spoken one when no spoken label is given', () => {
    const [asRecorded, first] = sessionLengthOptions(8, STANDARD, {
      asRecorded: (m) => `As is ${m}`,
      option: (m) => `${m} min`,
    });
    expect(asRecorded.accessibilityLabel).toBe('As is 8');
    expect(first.accessibilityLabel).toBe('10 min');
  });

  it('takes any list of lengths, in the order given', () => {
    expect(sessionLengthOptions(4, [5, 45], labels).map((o) => o.minutes)).toEqual([null, 5, 45]);
    expect(sessionLengthOptions(4, [], labels).map((o) => o.minutes)).toEqual([null]);
  });
});

describe('stepSessionDefault', () => {
  it('steps through as recorded, then each length, and holds at either end', () => {
    expect(stepSessionDefault(null, 1, STANDARD)).toBe(10);
    expect(stepSessionDefault(10, 1, STANDARD)).toBe(15);
    expect(stepSessionDefault(30, 1, STANDARD)).toBe(30);
    expect(stepSessionDefault(10, -1, STANDARD)).toBeNull();
    expect(stepSessionDefault(null, -1, STANDARD)).toBeNull();
  });

  it('treats a length not in the list as as recorded', () => {
    expect(stepSessionDefault(12, 1, STANDARD)).toBe(10);
    expect(stepSessionDefault(12, -1, STANDARD)).toBeNull();
  });

  it('stays at as recorded when there are no lengths', () => {
    expect(stepSessionDefault(null, 1, [])).toBeNull();
  });
});
