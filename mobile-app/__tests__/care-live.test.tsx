import { act, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { renderRouter } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import { DEMO_ELDER_ID } from '@/data/demoData';
import {
  announcePolledAlerts,
  markAlertPushed,
  resetAlertNotifications,
} from '@/services/alertNotifications';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';
import type { Alert, AlertType } from '@/types/models';

function newAlert(
  id: string,
  type: AlertType = 'SOS',
  status: Alert['status'] = 'active',
): Alert {
  return {
    id,
    elderId: DEMO_ELDER_ID,
    deviceId: null,
    type,
    source: 'app',
    status,
    createdAt: '2026-11-22T09:00:00.000Z',
    acknowledgement: null,
    location: null,
  };
}

function scheduledNotifications() {
  return jest.mocked(Notifications.scheduleNotificationAsync).mock.calls;
}

beforeEach(() => {
  jest.clearAllMocks();
  resetAlertNotifications();
});

describe('foreground alert announcements', () => {
  it('seeds the first snapshot without notifying', async () => {
    await announcePolledAlerts(DEMO_ELDER_ID, [newAlert('alert-seed-01')]);

    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('produces one clearly-labelled local notification per new urgent alert', async () => {
    await announcePolledAlerts(DEMO_ELDER_ID, []);
    await announcePolledAlerts(DEMO_ELDER_ID, [
      newAlert('alert-live-01'),
      newAlert('alert-live-02', 'FALL'),
    ]);

    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    const payload = scheduledNotifications()[0][0];
    expect(payload.content.title).toContain('تحديث مباشر');
    expect(payload.content.body).toContain('متابعة التطبيق');
    expect(payload.content.data).toMatchObject({
      alertId: 'alert-live-01',
      elderId: DEMO_ELDER_ID,
      type: 'SOS',
      localFallback: true,
    });

    await announcePolledAlerts(DEMO_ELDER_ID, [
      newAlert('alert-live-01'),
      newAlert('alert-live-02', 'FALL'),
    ]);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });

  it('never duplicates an alert already delivered by remote push', async () => {
    await announcePolledAlerts(DEMO_ELDER_ID, []);
    markAlertPushed('alert-pushed-01');

    await announcePolledAlerts(DEMO_ELDER_ID, [newAlert('alert-pushed-01')]);

    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('ignores offline device and already acknowledged alerts', async () => {
    await announcePolledAlerts(DEMO_ELDER_ID, []);
    await announcePolledAlerts(DEMO_ELDER_ID, [
      newAlert('alert-offline-new', 'DEVICE_OFFLINE'),
      newAlert('alert-acked', 'SOS', 'acknowledged'),
    ]);

    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});

describe('caregiver live refresh', () => {
  it('polls every few seconds while active and stops when backgrounded', async () => {
    const { deviceService } = await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    const snapshotSpy = jest.spyOn(deviceService, 'getCareSnapshot');
    const handlers: ((state: AppStateStatus) => void)[] = [];
    const addListener = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation(((type: string, handler: (state: AppStateStatus) => void) => {
        handlers.push(handler);
        return { remove: jest.fn() };
      }) as never);

    await renderRouter('./src/app', { initialUrl: '/caregiver' });
    await screen.findByText('فاطمة الحسن');
    const initialCalls = snapshotSpy.mock.calls.length;

    await waitFor(
      () => expect(snapshotSpy.mock.calls.length).toBeGreaterThan(initialCalls),
      { timeout: 6000 },
    );

    act(() => {
      handlers.forEach((handler) => handler('background'));
    });
    // Let the last in-flight poll settle before asserting that timers stop firing.
    await act(async () => {
      for (let index = 0; index < 5; index += 1) {
        await Promise.resolve();
      }
    });
    const callsWhenBackgrounded = snapshotSpy.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(snapshotSpy.mock.calls.length).toBe(callsWhenBackgrounded);
    addListener.mockRestore();
  }, 25000);
});
