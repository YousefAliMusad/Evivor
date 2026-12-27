import type { Alert, CareSnapshot } from '@/types/models';

export interface AcknowledgeAlertInput {
  alertId: string;
  caregiverId: string;
}

export interface DeviceService {
  getCareSnapshot(elderId: string): Promise<CareSnapshot>;
  acknowledgeAlert(input: AcknowledgeAlertInput): Promise<Alert>;
}
