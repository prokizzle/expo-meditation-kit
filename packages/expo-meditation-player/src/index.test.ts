import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';
import { MeditationPlayer } from './index';

jest.mock('expo-modules-core', () => {
  const native = {
    mount: jest.fn(() => Promise.resolve()),
    dismiss: jest.fn(),
    open: jest.fn(),
    close: jest.fn(),
    setProgress: jest.fn(),
    setBottomOffset: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  };
  return { requireNativeModule: jest.fn(() => native) };
});

// The real react-native entry needs the RN jest preset; only Platform.OS matters here.
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

describe('MeditationPlayer', () => {
  test('binds the native module named MeditationPlayer', () => {
    expect(requireNativeModule).toHaveBeenCalledWith('MeditationPlayer');
  });

  test('exposes the seven functions', () => {
    for (const name of [
      'mount',
      'dismiss',
      'open',
      'close',
      'setProgress',
      'setBottomOffset',
      'addStateListener',
    ] as const) {
      expect(typeof MeditationPlayer[name]).toBe('function');
    }
  });

  test('mount forwards the component names', async () => {
    const native = (requireNativeModule as jest.Mock)('MeditationPlayer');
    await MeditationPlayer.mount({ barComponent: 'Bar', playerComponent: 'Full' });
    expect(native.mount).toHaveBeenCalledWith('Bar', 'Full');
  });

  describe('bottom offset', () => {
    const originalOS = Platform.OS;
    const native = () => (requireNativeModule as jest.Mock)('MeditationPlayer');
    const setOS = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

    beforeEach(() => native().setBottomOffset.mockClear());
    afterEach(() => setOS(originalOS));

    test('mount on Android sets the offset before it mounts', async () => {
      setOS('android');
      await MeditationPlayer.mount({ barComponent: 'Bar', playerComponent: 'Full', bottomOffset: 76 });
      expect(native().setBottomOffset).toHaveBeenCalledWith(76);
      expect(native().setBottomOffset.mock.invocationCallOrder[0]).toBeLessThan(
        native().mount.mock.invocationCallOrder.at(-1),
      );
      expect(native().mount).toHaveBeenLastCalledWith('Bar', 'Full');
    });

    test('mount without an offset leaves the current offset alone', async () => {
      setOS('android');
      await MeditationPlayer.mount({ barComponent: 'Bar', playerComponent: 'Full' });
      expect(native().setBottomOffset).not.toHaveBeenCalled();
    });

    test('setBottomOffset clamps negative and non-finite values to 0', () => {
      setOS('android');
      MeditationPlayer.setBottomOffset(-4);
      MeditationPlayer.setBottomOffset(Number.NaN);
      expect(native().setBottomOffset.mock.calls).toEqual([[0], [0]]);
    });

    test('is a no-op on iOS, whose module has no such function', async () => {
      setOS('ios');
      MeditationPlayer.setBottomOffset(76);
      await MeditationPlayer.mount({ barComponent: 'Bar', playerComponent: 'Full', bottomOffset: 76 });
      expect(native().setBottomOffset).not.toHaveBeenCalled();
    });
  });

  test('addStateListener subscribes to state and returns a removable subscription', () => {
    const native = (requireNativeModule as jest.Mock)('MeditationPlayer');
    const cb = jest.fn();
    const sub = MeditationPlayer.addStateListener(cb);
    expect(native.addListener).toHaveBeenCalledWith('state', cb);
    expect(() => sub.remove()).not.toThrow();
  });
});
