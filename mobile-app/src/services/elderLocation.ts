import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Linking } from 'react-native';

import { getServices } from '@/services/registry';

const TASK_NAME = 'evivor-elder-location';
const LOCATION_INTERVAL_MS = 5 * 60 * 1000;
const MIN_SEND_INTERVAL_MS = 60 * 1000;
const MIN_DISTANCE_M = 50;

export type ElderLocationPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export interface ElderLocationState {
  permission: ElderLocationPermission;
  location: {
    latitude: number;
    longitude: number;
    accuracyM: number | null;
    capturedAt: string;
    source: 'gps' | 'last_known';
  } | null;
  fresh: boolean;
}

type StoredLocation = ElderLocationState['location'];

let tracking = false;
let lastLocation: StoredLocation = null;
let lastSendMs = 0;
let lastAttemptMs = 0;
let uploadInProgress = false;

function logLocationError(action: string, error: unknown): void {
  const errorType = error instanceof Error ? error.name : 'unknown';
  console.warn(`[EVIVor] ${action} failed (${errorType}).`);
}

export async function isTracking(): Promise<boolean> {
  if (tracking) {
    return true;
  }
  try {
    tracking = await Location.hasStartedLocationUpdatesAsync(TASK_NAME);
    return tracking;
  } catch (error) {
    logLocationError('Checking background location task', error);
    return false;
  }
}

export async function checkPermission(): Promise<ElderLocationPermission> {
  try {
    const foreground = await Location.getForegroundPermissionsAsync();
    if (!foreground.granted) {
      return foreground.canAskAgain ? 'undetermined' : 'denied';
    }
    const background = await Location.getBackgroundPermissionsAsync();
    if (background.granted) {
      return 'granted';
    }
    return background.canAskAgain ? 'undetermined' : 'denied';
  } catch (error) {
    logLocationError('Checking location permission', error);
    return 'unavailable';
  }
}

export async function requestPermission(): Promise<ElderLocationPermission> {
  try {
    let foreground = await Location.getForegroundPermissionsAsync();
    if (!foreground.granted) {
      if (!foreground.canAskAgain) {
        return 'denied';
      }
      foreground = await Location.requestForegroundPermissionsAsync();
    }
    if (!foreground.granted) {
      return 'denied';
    }

    let background = await Location.getBackgroundPermissionsAsync();
    if (!background.granted && background.canAskAgain) {
      background = await Location.requestBackgroundPermissionsAsync();
    }
    return background.granted ? 'granted' : 'denied';
  } catch (error) {
    logLocationError('Requesting location permission', error);
    return 'unavailable';
  }
}

export function openAppSettings(): void {
  void Linking.openSettings().catch((error: unknown) => {
    logLocationError('Opening app settings', error);
  });
}

export function shouldSendLocation(
  location: Location.LocationObject,
  previous: StoredLocation,
  lastSuccessfulSendMs: number,
  nowMs = Date.now(),
  lastAttemptedSendMs = 0,
): boolean {
  if (lastAttemptedSendMs > 0 && nowMs - lastAttemptedSendMs < MIN_SEND_INTERVAL_MS) {
    return false;
  }
  if (!previous) {
    return true;
  }
  if (nowMs - lastSuccessfulSendMs >= LOCATION_INTERVAL_MS) {
    return true;
  }

  const radians = Math.PI / 180;
  const latitude1 = previous.latitude * radians;
  const latitude2 = location.coords.latitude * radians;
  const latitudeDelta = (location.coords.latitude - previous.latitude) * radians;
  const longitudeDelta = (location.coords.longitude - previous.longitude) * radians;
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDelta / 2) ** 2;
  const distanceMeters = 2 * 6_371_000 * Math.asin(Math.sqrt(haversine));
  return distanceMeters >= MIN_DISTANCE_M;
}

async function sendLocation(location: Location.LocationObject): Promise<void> {
  if (uploadInProgress) {
    return;
  }
  uploadInProgress = true;
  lastAttemptMs = Date.now();
  try {
    const input = {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      accuracyM: location.coords.accuracy ?? null,
      capturedAt: new Date(location.timestamp).toISOString(),
      source: 'gps' as const,
    };
    await getServices().api.registerElderLocation(input);
    lastLocation = {
      latitude: input.latitude,
      longitude: input.longitude,
      accuracyM: input.accuracyM,
      capturedAt: input.capturedAt,
      source: input.source,
    };
    lastSendMs = Date.now();
  } finally {
    uploadInProgress = false;
  }
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
  TASK_NAME,
  async ({ data, error }) => {
    if (error) {
      logLocationError('Receiving background location update', error);
      return;
    }
    if (!data?.locations?.length) {
      return;
    }
    const location = data.locations[0];
    if (shouldSendLocation(location, lastLocation, lastSendMs, Date.now(), lastAttemptMs)) {
      try {
        await sendLocation(location);
      } catch (sendError) {
        logLocationError('Uploading background location', sendError);
      }
    }
  },
);

export async function startTracking(): Promise<boolean> {
  if (await isTracking()) {
    return true;
  }
  const permission = await requestPermission();
  if (permission !== 'granted') {
    return false;
  }
  try {
    if (!(await Location.hasServicesEnabledAsync())) {
      console.warn('[EVIVor] Background location not started: device location services are disabled.');
      return false;
    }
    await Location.startLocationUpdatesAsync(TASK_NAME, {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: MIN_DISTANCE_M,
      timeInterval: LOCATION_INTERVAL_MS,
      foregroundService: {
        notificationTitle: 'مشاركة موقعك في الخلفية',
        notificationBody: 'يتم تحديث الموقع لتنبيهات السقوط عند الحاجة.',
        notificationColor: '#0E3B3B',
        killServiceOnDestroy: false,
      },
    });
    tracking = true;

    try {
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (shouldSendLocation(current, lastLocation, lastSendMs, Date.now(), lastAttemptMs)) {
        await sendLocation(current);
      }
    } catch (error) {
      logLocationError('Getting the initial location fix', error);
    }
    return true;
  } catch (error) {
    tracking = false;
    logLocationError('Starting background location updates', error);
    return false;
  }
}

export async function stopTracking(): Promise<void> {
  try {
    if (tracking || (await Location.hasStartedLocationUpdatesAsync(TASK_NAME))) {
      await Location.stopLocationUpdatesAsync(TASK_NAME);
    }
  } catch (error) {
    logLocationError('Stopping background location updates', error);
  } finally {
    tracking = false;
    lastLocation = null;
    lastSendMs = 0;
    lastAttemptMs = 0;
    uploadInProgress = false;
  }
}
