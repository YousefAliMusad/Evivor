import { createDemoSnapshot } from '@/data/demoData';
import type { Alert, CareSnapshot } from '@/types/models';
import type {
  AcknowledgeAlertInput,
  DeviceService,
} from '@/services/DeviceService';

function copySnapshot(snapshot: CareSnapshot): CareSnapshot {
  return {
    ...snapshot,
    profile: {
      ...snapshot.profile,
      emergencyContact: snapshot.profile.emergencyContact
        ? { ...snapshot.profile.emergencyContact }
        : null,
    },
    device: snapshot.device ? { ...snapshot.device } : null,
    readings: snapshot.readings.map((reading) => ({ ...reading })),
    latestReading: snapshot.latestReading ? { ...snapshot.latestReading } : null,
    alerts: snapshot.alerts.map((alert) => ({
      ...alert,
      acknowledgement: alert.acknowledgement ? { ...alert.acknowledgement } : null,
    })),
    caregivers: snapshot.caregivers.map((caregiver) => ({ ...caregiver })),
  };
}

// In-memory demo data only; nothing here leaves the device.
export class MockDeviceService implements DeviceService {
  private snapshot: CareSnapshot;

  constructor(private readonly clock: () => Date = () => new Date()) {
    this.snapshot = createDemoSnapshot(this.clock());
  }

  async getCareSnapshot(elderId: string): Promise<CareSnapshot> {
    if (elderId !== this.snapshot.profile.id) {
      throw new Error(`Unknown elder: ${elderId}`);
    }
    return copySnapshot(this.snapshot);
  }

  async acknowledgeAlert({ alertId, caregiverId }: AcknowledgeAlertInput): Promise<Alert> {
    const caregiver = this.snapshot.caregivers.find(
      (item) => item.id === caregiverId,
    );
    if (!caregiver) {
      throw new Error(`Unknown caregiver: ${caregiverId}`);
    }

    const alert = this.snapshot.alerts.find((item) => item.id === alertId);
    if (!alert) {
      throw new Error(`Unknown alert: ${alertId}`);
    }

    if (alert.status === 'active') {
      this.snapshot = {
        ...this.snapshot,
        alerts: this.snapshot.alerts.map((item) =>
          item.id === alertId
            ? {
                ...item,
                status: 'acknowledged',
                acknowledgement: {
                  acknowledgedAt: this.clock().toISOString(),
                  caregiverId,
                  caregiverName: caregiver.fullName,
                },
              }
            : item,
        ),
      };
    }

    const updated = this.snapshot.alerts.find((item) => item.id === alertId);
    if (!updated) {
      throw new Error(`Unknown alert: ${alertId}`);
    }
    return { ...updated, acknowledgement: updated.acknowledgement && { ...updated.acknowledgement } };
  }
}
