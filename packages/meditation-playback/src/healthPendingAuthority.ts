import { Platform } from 'react-native';

/**
 * Whether the native writer itself keeps a mindful session that finished before access was decided,
 * and writes it once access is granted. iOS HealthKitWriter does (its pending session, stamped with
 * the session id as its sync identifier), so on iOS native is the single authority and JS keeps no
 * backlog: two keepers would write the session twice. Android's HealthConnectWriter writes only with
 * access already granted and keeps nothing, so there the JS backlog stays.
 */
export function nativeKeepsPendingSession(): boolean {
  try {
    return Platform.OS === 'ios';
  } catch {
    return false;
  }
}
