import { act, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { renderRouter } from 'expo-router/testing-library';

import { DEMO_ELDER_ID } from '@/data/demoData';
import {
  announcePolledAlerts,
  resetAlertNotifications,
} from '@/services/alertNotifications';
import type { DeviceService } from '@/services/DeviceService';
import { MockDeviceService } from '@/services/MockDeviceService';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';
import type { Alert } from '@/types/models';
import { requestLocalAlertPermission } from '@/services/push';
import { PermissionStatus } from 'expo';

function polledAlert(id: string, type: Alert['type'] = 'SOS'): Alert {
  return {
    id,
    elderId: DEMO_ELDER_ID,
    deviceId: null,
    type,
    source: 'app',
    status: 'active',
    createdAt: '2026-11-22T09:00:00.000Z',
    acknowledgement: null,
    location: null,
  };
}

describe('polled alert notification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAlertNotifications();
  });

  it('shows one local notification for an alert discovered by polling', async () => {
    const base = new MockDeviceService();
    let calls = 0;
    const deviceService: DeviceService = {
      getCareSnapshot: async (elderId) => {
        calls += 1;
        const snapshot = await base.getCareSnapshot(elderId);
        if (calls === 1) {
          return snapshot;
        }
        return {
          ...snapshot,
          alerts: [polledAlert('alert-polled-01'), ...snapshot.alerts],
        };
      },
      acknowledgeAlert: (input) => base.acknowledgeAlert(input),
    };
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
      deviceService,
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver' });
    await screen.findByText('فاطمة الحسن');

    await waitFor(
      () =>
        expect(
          Notifications.scheduleNotificationAsync,
        ).toHaveBeenCalledTimes(1),
      { timeout: 8000 },
    );
    const payload = jest.mocked(Notifications.scheduleNotificationAsync).mock
      .calls[0][0];
    expect(payload.content.title).toContain('تحديث مباشر');
    expect(payload.content.data).toMatchObject({
      alertId: 'alert-polled-01',
      localFallback: true,
    });
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  }, 25000);

  it('uses the exhibition banner text and alert navigation target for FALL', async () => {
    await announcePolledAlerts(DEMO_ELDER_ID, []);
    await announcePolledAlerts(DEMO_ELDER_ID, [
      polledAlert('fall-local-01', 'FALL'),
    ]);

    await waitFor(() =>
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1),
    );
    const request = jest.mocked(Notifications.scheduleNotificationAsync).mock
      .calls[0][0];
    expect(request.content.title).toBe('DANGER — Possible Fall Detected');
    expect(request.content.body).toBe(
      "Possible fall detected. Open EVIVor to view the Elder's latest available location.",
    );
    expect(request.content.data).toMatchObject({
      alertId: 'fall-local-01',
      elderId: DEMO_ELDER_ID,
      type: 'FALL',
      navigationTarget: '/caregiver/alerts',
      localFallback: true,
    });
  });

  it('requests local notification permission without requiring an Expo push token', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce({
      granted: false,
      canAskAgain: true,
      expires: 'never',
      status: PermissionStatus.UNDETERMINED,
    });
    await expect(requestLocalAlertPermission()).resolves.toBe(true);
    expect(Notifications.getPermissionsAsync).toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });
});
