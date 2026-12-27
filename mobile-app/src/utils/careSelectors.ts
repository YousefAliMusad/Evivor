import type { Alert, VitalReading } from '@/types/models';

export function getLatestReading(
  readings: VitalReading[],
): VitalReading | null {
  if (readings.length === 0) {
    return null;
  }
  return readings.reduce((latest, reading) =>
    new Date(reading.recordedAt).getTime() >
    new Date(latest.recordedAt).getTime()
      ? reading
      : latest,
  );
}

export function sortAlertsNewestFirst(alerts: Alert[]): Alert[] {
  return [...alerts].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export function getActiveAlerts(alerts: Alert[]): Alert[] {
  return sortAlertsNewestFirst(
    alerts.filter((alert) => alert.status === 'active'),
  );
}

export function getAcknowledgedAlerts(alerts: Alert[]): Alert[] {
  return sortAlertsNewestFirst(
    alerts.filter((alert) => alert.status === 'acknowledged'),
  );
}

export function sortReadingsOldestFirst(
  readings: VitalReading[],
): VitalReading[] {
  return [...readings].sort(
    (a, b) =>
      new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime(),
  );
}
