import * as Location from 'expo-location';
import { PermissionStatus } from 'expo';

import {
  requestPermission,
  shouldSendLocation,
  startTracking,
  stopTracking,
} from '@/services/elderLocation';
import { getServices } from '@/services/registry';

const mockRegisterElderLocation = jest.fn();

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getBackgroundPermissionsAsync: jest.fn(),
  requestBackgroundPermissionsAsync: jest.fn(),
  hasServicesEnabledAsync: jest.fn(),
  hasStartedLocationUpdatesAsync: jest.fn(),
  startLocationUpdatesAsync: jest.fn(),
  stopLocationUpdatesAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
}));

jest.mock('@/services/registry', () => ({
  getServices: jest.fn(() => ({
    api: { registerElderLocation: mockRegisterElderLocation },
  })),
}));

function permission(
  granted: boolean,
  canAskAgain: boolean,
): Awaited<ReturnType<typeof Location.getForegroundPermissionsAsync>> {
  return {
    granted,
    canAskAgain,
    expires: 'never',
    status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
  };
}

function fix(latitude = 30, longitude = 31): Location.LocationObject {
  return {
    coords: {
      latitude,
      longitude,
      altitude: null,
      accuracy: 10,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
    },
    timestamp: Date.now(),
  };
}

describe('elder background location service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRegisterElderLocation.mockReset();
  });

  it('requests background permission even when foreground permission was already granted', async () => {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission(true, true));
    jest
      .mocked(Location.getBackgroundPermissionsAsync)
      .mockResolvedValue(permission(false, true));
    jest
      .mocked(Location.requestBackgroundPermissionsAsync)
      .mockResolvedValue(permission(true, true));

    await expect(requestPermission()).resolves.toBe('granted');
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.requestBackgroundPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('uploads the genuine initial fix through the registered location task', async () => {
    jest.mocked(Location.hasStartedLocationUpdatesAsync).mockResolvedValue(false);
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission(true, true));
    jest.mocked(Location.getBackgroundPermissionsAsync).mockResolvedValue(permission(true, true));
    jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(true);
    jest.mocked(Location.startLocationUpdatesAsync).mockResolvedValue(undefined);
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue(fix());
    mockRegisterElderLocation.mockResolvedValue(undefined);

    await expect(startTracking()).resolves.toBe(true);

    expect(Location.startLocationUpdatesAsync).toHaveBeenCalledWith(
      'evivor-elder-location',
      expect.objectContaining({
        distanceInterval: 50,
        timeInterval: 5 * 60 * 1000,
        foregroundService: expect.objectContaining({ killServiceOnDestroy: false }),
      }),
    );
    expect(mockRegisterElderLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: 30,
        longitude: 31,
        accuracyM: 10,
        source: 'gps',
      }),
    );
    expect(jest.mocked(getServices)).toHaveBeenCalled();

    await stopTracking();
  });

  it('refreshes a stationary location periodically and throttles repeated attempts', () => {
    const now = 1_000_000;
    const previous = {
      latitude: 30,
      longitude: 31,
      accuracyM: 10,
      capturedAt: new Date(now - 5 * 60 * 1000).toISOString(),
      source: 'gps' as const,
    };

    expect(shouldSendLocation(fix(), previous, now - 5 * 60 * 1000, now, 0)).toBe(true);
    expect(shouldSendLocation(fix(30.001, 31), previous, now - 30_000, now, now - 30_000)).toBe(
      false,
    );
  });
});
