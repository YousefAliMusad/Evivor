import * as Location from 'expo-location';
import { Linking } from 'react-native';

import type { SosLocationInput } from '@/services/api/EvivorApi';

export type ForegroundPermission = 'granted' | 'denied' | 'undetermined';

export interface SosLocationOutcome {
  location: SosLocationInput | null;
  /** True when the fix is the last known one instead of a fresh reading. */
  approximate: boolean;
  permission: ForegroundPermission | 'unavailable';
}

const DEFAULT_TIMEOUT_MS = 8_000;
const LAST_KNOWN_MAX_AGE_MS = 5 * 60_000;
const LAST_KNOWN_MAX_ACCURACY_M = 250;

async function permissionState(): Promise<ForegroundPermission> {
  const permission = await Location.getForegroundPermissionsAsync();
  return permission.granted ? 'granted' : permission.canAskAgain ? 'undetermined' : 'denied';
}

export async function checkLocationPermission(): Promise<ForegroundPermission> {
  try {
    return await permissionState();
  } catch {
    return 'denied';
  }
}

export async function requestLocationPermission(): Promise<ForegroundPermission> {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.granted) {
      return 'granted';
    }
    if (!current.canAskAgain) {
      return 'denied';
    }
    const asked = await Location.requestForegroundPermissionsAsync();
    return asked.granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function openAppSettings(): void {
  void Linking.openSettings().catch(() => undefined);
}

function toInput(
  position: Location.LocationObject,
  source: 'gps' | 'last_known',
): SosLocationInput {
  const { latitude, longitude, accuracy } = position.coords;
  return {
    latitude,
    longitude,
    accuracyM: accuracy ?? null,
    capturedAt: new Date(position.timestamp).toISOString(),
    source,
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } catch {
    return null;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Best available fix for an SOS. Bounded: never blocks the alert for longer than the timeout.
 * Returns no location (instead of an invented one) when permission or GPS is unavailable.
 */
export async function acquireSosLocation(
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<SosLocationOutcome> {
  const permission = await requestLocationPermission();
  if (permission !== 'granted') {
    return { location: null, approximate: false, permission };
  }
  try {
    if (!(await Location.hasServicesEnabledAsync())) {
      return { location: null, approximate: false, permission: 'unavailable' };
    }
    const current = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      timeoutMs,
    );
    if (current) {
      return { location: toInput(current, 'gps'), approximate: false, permission };
    }
    const lastKnown = await withTimeout(
      Location.getLastKnownPositionAsync({
        maxAge: LAST_KNOWN_MAX_AGE_MS,
        requiredAccuracy: LAST_KNOWN_MAX_ACCURACY_M,
      }),
      Math.min(timeoutMs, 2_000),
    );
    if (lastKnown) {
      return { location: toInput(lastKnown, 'last_known'), approximate: true, permission };
    }
    return { location: null, approximate: false, permission: 'unavailable' };
  } catch {
    return { location: null, approximate: false, permission: 'unavailable' };
  }
}

export function mapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps?q=${latitude},${longitude}`;
}

export function openInMaps(latitude: number, longitude: number): void {
  void Linking.openURL(mapsUrl(latitude, longitude)).catch(() => undefined);
}
