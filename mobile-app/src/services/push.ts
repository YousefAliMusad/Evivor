import {
  AndroidImportance,
  AndroidNotificationVisibility,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationResponse,
} from 'expo-notifications';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { colors } from '@/theme';

// Android freezes channel importance/sound/vibration at creation time, so emergency behaviour
// changes ship under a new channel id (kept in sync with the backend push payload).
export const ALERT_CHANNEL_ID = 'evivor-emergency-v2';

export type PushTokenResult =
  | { status: 'granted'; token: string }
  | { status: 'denied' }
  | { status: 'unavailable'; reason: string };

export interface AlertTarget {
  alertId: string;
  elderId: string;
}

export interface PushService {
  obtainToken(): Promise<PushTokenResult>;
}

let handlerInstalled = false;

export function installForegroundHandler(): void {
  if (handlerInstalled) {
    return;
  }
  handlerInstalled = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// Android 13+ only shows the permission prompt once a channel exists.
async function ensureAlertChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  await setNotificationChannelAsync(ALERT_CHANNEL_ID, {
    name: 'تنبيهات الطوارئ',
    description: 'تنبيهات السقوط وطلب المساعدة وانقطاع السوار',
    importance: AndroidImportance.HIGH,
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 300, 200, 300],
    lightColor: colors.deepTeal,
  });
}

export async function requestLocalAlertPermission(): Promise<boolean> {
  await ensureAlertChannel();
  let permission = await getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) {
    permission = await requestPermissionsAsync();
  }
  return permission.granted;
}

export const expoPushService: PushService = {
  async obtainToken() {
    try {
      if (!(await requestLocalAlertPermission())) {
        return { status: 'denied' };
      }
      // Uses extra.eas.projectId from app config; rejects until `eas init` has been run.
      const { data } = await getExpoPushTokenAsync();
      return { status: 'granted', token: data };
    } catch (error) {
      return {
        status: 'unavailable',
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  },
};

export function alertTargetFrom(
  response: NotificationResponse | null,
): AlertTarget | null {
  if (
    !response ||
    response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
  ) {
    return null;
  }
  const data = response.notification.request.content.data as
    | Record<string, unknown>
    | undefined;
  const alertId = data?.alertId;
  const elderId = data?.elderId;
  if (typeof alertId !== 'string' || typeof elderId !== 'string') {
    return null;
  }
  return { alertId, elderId };
}
