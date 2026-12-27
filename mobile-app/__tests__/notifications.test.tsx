import { screen, waitFor, within } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { renderRouter } from 'expo-router/testing-library';

import type { DeviceService } from '@/services/DeviceService';
import { MockDeviceService } from '@/services/MockDeviceService';
import { DEMO_ELDER_ID } from '@/data/demoData';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

function responseFor(alertId: string, elderId: string) {
  return {
    actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
    notification: {
      request: { content: { data: { alertId, elderId } } },
    },
  } as unknown as Notifications.NotificationResponse;
}

describe('notification handling', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
  });

  afterEach(() => {
    jest.mocked(Notifications.getLastNotificationResponse).mockReturnValue(null);
  });

  it('opens the alert from a cold-start notification tap', async () => {
    jest
      .mocked(Notifications.getLastNotificationResponse)
      .mockReturnValue(responseFor('alert-sos-01', DEMO_ELDER_ID));

    await renderRouter('./src/app', { initialUrl: '/caregiver' });

    await waitFor(() =>
      expect(screen).toHavePathname('/caregiver/alerts'),
    );
    const highlighted = await screen.findByTestId('highlighted-alert');
    expect(within(highlighted).getByText('طلب مساعدة')).toBeTruthy();
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it('ignores notification data without a usable alert target', async () => {
    jest.mocked(Notifications.getLastNotificationResponse).mockReturnValue({
      actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
      notification: { request: { content: { data: {} } } },
    } as unknown as Notifications.NotificationResponse);

    await renderRouter('./src/app', { initialUrl: '/caregiver' });

    expect(await screen.findByText('فاطمة الحسن')).toBeTruthy();
    expect(screen).toHavePathname('/caregiver');
    expect(
      screen.queryByTestId('highlighted-alert'),
    ).toBeNull();
  });

  it('opens a fall alert from a notification tap with location data', async () => {
    const base = new MockDeviceService();
    const deviceService: DeviceService = {
      getCareSnapshot: async (elderId) => {
        const snapshot = await base.getCareSnapshot(elderId);
        const fallAlert = snapshot.alerts.find((a) => a.id === 'alert-fall-01');
        if (fallAlert) {
          fallAlert.location = {
            latitude: 30.044419,
            longitude: 31.235712,
            accuracyM: 12.5,
            capturedAt: '2026-11-21T08:59:00+00:00',
            source: 'gps',
            isApproximate: false,
          };
        }
        return snapshot;
      },
      acknowledgeAlert: (input) => base.acknowledgeAlert(input),
    };

    jest
      .mocked(Notifications.getLastNotificationResponse)
      .mockReturnValue({
        actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
        notification: {
          request: {
            content: {
              data: {
                alertId: 'alert-fall-01',
                elderId: DEMO_ELDER_ID,
                type: 'FALL',
                location: {
                  latitude: 30.044419,
                  longitude: 31.235712,
                  accuracy_m: 12.5,
                  captured_at: '2026-11-21T08:59:00+00:00',
                  source: 'gps',
                },
              },
            },
          },
        },
      } as unknown as Notifications.NotificationResponse);

    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
      deviceService,
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver' });

    await waitFor(() =>
      expect(screen).toHavePathname('/caregiver/alerts'),
    );
    const highlighted = await screen.findByTestId('highlighted-alert');
    expect(within(highlighted).getByText('سقوط محتمل')).toBeTruthy();
    expect(
      within(highlighted).getByTestId('alert-location-alert-fall-01'),
    ).toBeTruthy();
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });
});
