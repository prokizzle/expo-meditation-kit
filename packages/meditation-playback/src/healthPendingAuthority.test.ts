const mockPlatform: { OS: string } = { OS: 'ios' };
jest.mock('react-native', () => ({
  get Platform() {
    if (mockPlatform.OS === 'throw') throw new Error('no platform');
    return mockPlatform;
  },
}));

import { nativeKeepsPendingSession } from './healthPendingAuthority';

test('iOS native keeps the pending session, so JS does not', () => {
  mockPlatform.OS = 'ios';
  expect(nativeKeepsPendingSession()).toBe(true);
});

test('Android native keeps nothing, so the JS backlog stays', () => {
  mockPlatform.OS = 'android';
  expect(nativeKeepsPendingSession()).toBe(false);
});

test('an unreadable platform keeps the JS backlog', () => {
  mockPlatform.OS = 'throw';
  expect(nativeKeepsPendingSession()).toBe(false);
});
