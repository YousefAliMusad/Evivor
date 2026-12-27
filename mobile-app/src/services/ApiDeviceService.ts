import type { EvivorApi } from '@/services/api/EvivorApi';
import type {
  AcknowledgeAlertInput,
  DeviceService,
} from '@/services/DeviceService';
import type { Alert, CareSnapshot } from '@/types/models';

export class ApiDeviceService implements DeviceService {
  constructor(private readonly api: EvivorApi) {}

  async getCareSnapshot(elderId: string): Promise<CareSnapshot> {
    const [overview, alerts, readings] = await Promise.all([
      this.api.getOverview(elderId),
      this.api.listAlerts(elderId),
      this.api.listReadings(elderId),
    ]);
    return {
      profile: overview.profile,
      device: overview.device,
      readings,
      latestReading: overview.latestReading,
      alerts,
      caregivers: overview.caregivers,
      generatedAt: overview.serverTime,
      isDemo:
        readings.some((reading) => reading.source === 'demo') ||
        alerts.some((alert) => alert.source === 'demo') ||
        overview.latestReading?.source === 'demo',
    };
  }

  // The server attributes the acknowledgement to the signed-in caregiver.
  acknowledgeAlert({ alertId }: AcknowledgeAlertInput): Promise<Alert> {
    return this.api.acknowledgeAlert(alertId);
  }
}
