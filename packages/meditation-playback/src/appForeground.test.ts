import { AppState } from 'react-native';
import { isAppActive, onceAppActive } from './appForeground';

const mockAppState: { currentState: string | null; listeners: ((s: string) => void)[] } = { currentState: 'active', listeners: [] };
const mockRemove = jest.fn();

jest.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return mockAppState.currentState;
    },
    addEventListener: jest.fn((_type: string, cb: (s: string) => void) => {
      mockAppState.listeners.push(cb);
      return { remove: mockRemove };
    }),
  },
}));

describe('isAppActive', () => {
  it('is false only in the background or while inactive', () => {
    for (const [state, active] of [['active', true], ['background', false], ['inactive', false], ['unknown', true], [null, true]] as const) {
      mockAppState.currentState = state;
      expect(isAppActive()).toBe(active);
    }
  });
});

describe('onceAppActive', () => {
  it('calls back once, on the first return to the foreground, then stops listening', () => {
    const cb = jest.fn();
    onceAppActive(cb);
    expect(AppState.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    const [listener] = mockAppState.listeners;
    listener('inactive');
    expect(cb).not.toHaveBeenCalled();
    listener('active');
    expect(cb).toHaveBeenCalledTimes(1);
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });
});
