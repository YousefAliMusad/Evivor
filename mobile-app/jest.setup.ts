import * as mockReact from 'react';
import { AppState, View as mockView } from 'react-native';

// The RN jest mock leaves currentState as a jest.fn(); app code compares it to a real status string.
(AppState as unknown as { currentState: string }).currentState = 'active';

jest.mock('@expo-google-fonts/readex-pro', () => ({
  useFonts: () => [true, null],
  ReadexPro_400Regular: 'ReadexPro_400Regular',
  ReadexPro_500Medium: 'ReadexPro_500Medium',
  ReadexPro_700Bold: 'ReadexPro_700Bold',
}));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
});

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  AndroidNotificationVisibility: { PRIVATE: 0 },
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({
    granted: true,
    canAskAgain: true,
    status: 'granted',
  })),
  requestPermissionsAsync: jest.fn(async () => ({
    granted: true,
    canAskAgain: true,
    status: 'granted',
  })),
  getExpoPushTokenAsync: jest.fn(async () => ({
    data: 'ExponentPushToken[test]',
  })),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  scheduleNotificationAsync: jest.fn(async () => 'local-notification'),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
}));

jest.mock('expo-camera', () => ({
  CameraView: (props: object) =>
    mockReact.createElement(mockView as never, props as never),
  useCameraPermissions: jest.fn(() => [
    { granted: true, canAskAgain: true, status: 'granted', expires: 'never' },
    jest.fn(async () => ({
      granted: true,
      canAskAgain: true,
      status: 'granted',
    })),
  ]),
}));

jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: jest.fn(async () => ({
    granted: true,
    canAskAgain: true,
    status: 'granted',
    expires: 'never',
  })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({
    granted: true,
    canAskAgain: true,
    status: 'granted',
    expires: 'never',
  })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 30.044419, longitude: 31.235712, accuracy: 8 },
    timestamp: Date.now(),
  })),
  getLastKnownPositionAsync: jest.fn(async () => null),
}));
