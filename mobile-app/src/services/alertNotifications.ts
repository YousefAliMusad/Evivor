import * as Notifications from 'expo-notifications';

import type { Alert } from '@/types/models';

// Alert ids already surfaced by another notification path are not announced twice.
const pushedAlertIds = new Set<string>();
// Every alert id the UI has already seen (the first snapshot is seeded, not announced).
const announcedAlertIds = new Set<string>();
const seededElders = new Set<string>();

export function markAlertPushed(alertId: unknown): void {
  if (typeof alertId === 'string' && alertId) {
    pushedAlertIds.add(alertId);
  }
}

export function resetAlertNotifications(): void {
  pushedAlertIds.clear();
  announcedAlertIds.clear();
  seededElders.clear();
}

function urgentLabel(alert: Alert): string {
  return alert.type === 'SOS' ? 'طلب مساعدة' : 'سقوط محتمل';
}

/**
 * Called with each caregiver snapshot. Alerts discovered by the active 4-second poll produce one
 * local notification; the in-app alert list remains available if Android suppresses the banner.
 */
export async function announcePolledAlerts(
  elderId: string,
  alerts: Alert[],
): Promise<void> {
  if (!seededElders.has(elderId)) {
    seededElders.add(elderId);
    alerts.filter((alert) => alert.elderId === elderId).forEach((alert) => announcedAlertIds.add(alert.id));
    return;
  }
  const fresh = alerts.filter(
    (alert) =>
      alert.elderId === elderId &&
      alert.status === 'active' &&
      (alert.type === 'SOS' || alert.type === 'FALL') &&
      !announcedAlertIds.has(alert.id),
  );
  for (const alert of fresh) {
    announcedAlertIds.add(alert.id);
    if (pushedAlertIds.has(alert.id)) {
      continue;
    }
    try {
      const fall = alert.type === 'FALL';
      await Notifications.scheduleNotificationAsync({
        content: {
          title: fall
            ? 'DANGER — Possible Fall Detected'
            : 'تحديث مباشر — تنبيه طارئ',
          body: fall
            ? "Possible fall detected. Open EVIVor to view the Elder's latest available location."
            : `${urgentLabel(alert)} جديد اتسجل. الإشعار ده من متابعة التطبيق، افتح تاب التنبيهات.`,
          sound: 'default',
          data: {
            alertId: alert.id,
            elderId: alert.elderId,
            type: alert.type,
            localFallback: true,
            navigationTarget: '/caregiver/alerts',
          },
        },
        trigger: null,
      });
    } catch (error) {
      const errorType = error instanceof Error ? error.name : 'unknown';
      console.warn(`[EVIVor] Could not schedule local alert notification (${errorType}).`);
    }
  }
}
