import { requireNativeModule } from 'expo-modules-core';
import { MeditationPlayer } from './index';

jest.mock('expo-modules-core', () => {
  const native = {
    mount: jest.fn(() => Promise.resolve()),
    dismiss: jest.fn(),
    open: jest.fn(),
    close: jest.fn(),
    setProgress: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  };
  return { requireNativeModule: jest.fn(() => native) };
});

describe('MeditationPlayer', () => {
  test('binds the native module named MeditationPlayer', () => {
    expect(requireNativeModule).toHaveBeenCalledWith('MeditationPlayer');
  });

  test('exposes the six functions', () => {
    for (const name of ['mount', 'dismiss', 'open', 'close', 'setProgress', 'addStateListener'] as const) {
      expect(typeof MeditationPlayer[name]).toBe('function');
    }
  });

  test('mount forwards the component names', async () => {
    const native = (requireNativeModule as jest.Mock)('MeditationPlayer');
    await MeditationPlayer.mount({ barComponent: 'Bar', playerComponent: 'Full' });
    expect(native.mount).toHaveBeenCalledWith('Bar', 'Full');
  });

  test('addStateListener subscribes to state and returns a removable subscription', () => {
    const native = (requireNativeModule as jest.Mock)('MeditationPlayer');
    const cb = jest.fn();
    const sub = MeditationPlayer.addStateListener(cb);
    expect(native.addListener).toHaveBeenCalledWith('state', cb);
    expect(() => sub.remove()).not.toThrow();
  });
});
