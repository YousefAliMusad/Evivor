import { DEMO_ELDER_ID } from '@/data/demoData';
import { MockDeviceService } from '@/services/MockDeviceService';

const FIXED_NOW = new Date('2026-11-21T12:00:00.000Z');

function createService() {
  return new MockDeviceService(() => FIXED_NOW);
}

describe('MockDeviceService', () => {
  it('returns a demo care snapshot with the full care team', async () => {
    const snapshot = await createService().getCareSnapshot(DEMO_ELDER_ID);

    expect(snapshot.isDemo).toBe(true);
    expect(snapshot.profile.fullName).toBe('فاطمة الحسن');
    expect(snapshot.caregivers.map((caregiver) => caregiver.id)).toEqual([
      'cg-amina',
      'cg-khalid',
      'cg-layla',
    ]);
    expect(snapshot.device?.status).toBe('connected');
    expect(new Date(snapshot.device?.lastSyncAt ?? '').getTime()).toBe(
      FIXED_NOW.getTime() - 3 * 60_000,
    );
  });

  it('marks every reading as demo data and includes all alert types', async () => {
    const snapshot = await createService().getCareSnapshot(DEMO_ELDER_ID);

    expect(snapshot.readings).toHaveLength(12);
    expect(
      snapshot.readings.every((reading) => reading.source === 'demo'),
    ).toBe(true);
    expect(snapshot.alerts.map((alert) => alert.type).sort()).toEqual([
      'DEVICE_OFFLINE',
      'FALL',
      'SOS',
    ]);
  });

  it('refuses to serve any elder other than the demo elder', async () => {
    await expect(
      createService().getCareSnapshot('someone-else'),
    ).rejects.toThrow('Unknown elder');
  });

  it('acknowledges an active alert and persists the change', async () => {
    const service = createService();
    const before = await service.getCareSnapshot(DEMO_ELDER_ID);
    const activeAlert = before.alerts.find((alert) => alert.status === 'active');

    expect(activeAlert).toBeDefined();

    const updated = await service.acknowledgeAlert({
      alertId: activeAlert!.id,
      caregiverId: 'cg-amina',
    });

    expect(updated.status).toBe('acknowledged');
    expect(updated.acknowledgement).toMatchObject({
      caregiverId: 'cg-amina',
      caregiverName: 'أمينة الحسن',
      acknowledgedAt: FIXED_NOW.toISOString(),
    });

    const after = await service.getCareSnapshot(DEMO_ELDER_ID);
    const persisted = after.alerts.find((alert) => alert.id === activeAlert!.id);
    expect(persisted?.status).toBe('acknowledged');
  });

  it('rejects unknown alerts and caregivers', async () => {
    const service = createService();

    await expect(
      service.acknowledgeAlert({
        alertId: 'missing-alert',
        caregiverId: 'cg-amina',
      }),
    ).rejects.toThrow('Unknown alert');

    await expect(
      service.acknowledgeAlert({
        alertId: 'alert-fall-01',
        caregiverId: 'missing-caregiver',
      }),
    ).rejects.toThrow('Unknown caregiver');
  });
});
