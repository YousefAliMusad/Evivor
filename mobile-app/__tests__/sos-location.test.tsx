import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { renderRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import { AlertCard } from '@/components/AlertCard';
import { acquireSosLocation, mapsUrl } from '@/services/location';
import { ELDER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';
import type { Alert, AlertLocation } from '@/types/models';

const FIX_TIMESTAMP = Date.parse('2026-11-22T09:00:00.000Z');

const CURRENT_FIX = {
  coords: { latitude: 30.044419, longitude: 31.235712, accuracy: 8 },
  timestamp: FIX_TIMESTAMP,
} as never;

const LAST_KNOWN_FIX = {
  coords: { latitude: 30.1, longitude: 31.3, accuracy: 120 },
  timestamp: FIX_TIMESTAMP,
} as never;

function permission(granted: boolean, canAskAgain = true) {
  return {
    granted,
    canAskAgain,
    status: granted ? 'granted' : canAskAgain ? 'undetermined' : 'denied',
    expires: 'never',
  } as never;
}

function resetLocationMocks() {
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission(true));
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue(permission(true));
  jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(true);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue(CURRENT_FIX);
  jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValue(null);
}

async function sendSos(user: ReturnType<typeof userEvent.setup>) {
  await user.press(await screen.findByTestId('sos-request'));
  await user.press(await screen.findByTestId('sos-confirm'));
}

describe('acquireSosLocation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetLocationMocks();
  });

  it('returns a precise fix when permission is already granted', async () => {
    const outcome = await acquireSosLocation();

    expect(outcome).toEqual({
      location: {
        latitude: 30.044419,
        longitude: 31.235712,
        accuracyM: 8,
        capturedAt: '2026-11-22T09:00:00.000Z',
        source: 'gps',
      },
      approximate: false,
      permission: 'granted',
    });
  });

  it('does not ask again when permission is permanently denied', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission(false, false));

    const outcome = await acquireSosLocation();

    expect(outcome).toEqual({
      location: null,
      approximate: false,
      permission: 'denied',
    });
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('records the denial when the user rejects the request', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission(false, true));
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue(permission(false, false));

    const outcome = await acquireSosLocation();

    expect(outcome).toMatchObject({ location: null, permission: 'denied' });
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('falls back to the last known fix, marked approximate, after a timeout', async () => {
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockReturnValue(new Promise(() => {}) as never);
    jest
      .mocked(Location.getLastKnownPositionAsync)
      .mockResolvedValue(LAST_KNOWN_FIX);

    const outcome = await acquireSosLocation(30);

    expect(outcome.approximate).toBe(true);
    expect(outcome.permission).toBe('granted');
    expect(outcome.location).toMatchObject({
      latitude: 30.1,
      longitude: 31.3,
      accuracyM: 120,
      source: 'last_known',
    });
  });

  it('sends no location when acquisition times out and nothing is cached', async () => {
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockReturnValue(new Promise(() => {}) as never);

    const outcome = await acquireSosLocation(30);

    expect(outcome).toEqual({
      location: null,
      approximate: false,
      permission: 'unavailable',
    });
  });

  it('falls back to the last known fix when the fresh fix fails', async () => {
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockRejectedValue(new Error('no fix'));
    jest
      .mocked(Location.getLastKnownPositionAsync)
      .mockResolvedValue(LAST_KNOWN_FIX);

    const outcome = await acquireSosLocation();

    expect(outcome.location).toMatchObject({ source: 'last_known' });
  });

  it('reports an unavailable location when GPS is switched off', async () => {
    jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(false);

    const outcome = await acquireSosLocation();

    expect(outcome).toEqual({
      location: null,
      approximate: false,
      permission: 'unavailable',
    });
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('builds the documented Google Maps link', () => {
    expect(mapsUrl(30.044419, 31.235712)).toBe(
      'https://www.google.com/maps?q=30.044419,31.235712',
    );
  });
});

describe('elder SOS with location', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetLocationMocks();
  });

  it('attaches the current location to the SOS', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/help' });

    await waitFor(() =>
      expect(screen.getByTestId('sos-location-status')).toHaveTextContent(
        /مسموح/,
      ),
    );
    await sendSos(user);

    expect(
      await screen.findByText(
        'تم إرفاق موقعك الحالي مع التنبيه لفريق الرعاية.',
      ),
    ).toBeTruthy();
    expect(api.sosLocations).toHaveLength(1);
    expect(api.sosLocations[0]).toMatchObject({
      latitude: 30.044419,
      longitude: 31.235712,
      accuracyM: 8,
      source: 'gps',
    });
  });

  it('sends the SOS without a location when permission is denied and links to settings', async () => {
    const openSettings = jest
      .spyOn(Linking, 'openSettings')
      .mockResolvedValue(undefined as never);
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission(false, false));
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/help' });

    expect(
      await screen.findByText('مقفول — تقدر تفتحه من إعدادات التطبيق.'),
    ).toBeTruthy();
    await user.press(screen.getByTestId('sos-location-enable'));
    expect(openSettings).toHaveBeenCalledTimes(1);

    await sendSos(user);

    expect(
      await screen.findByText(
        'التنبيه اتبعت من غير موقع، لأن التطبيق مقدرش يحدد مكانك.',
      ),
    ).toBeTruthy();
    expect(api.sosLocations).toEqual([null]);
    openSettings.mockRestore();
  });

  it('does not send a location when permission is revoked before the SOS', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValueOnce(permission(true))
      .mockResolvedValue(permission(false, false));
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/help' });

    await waitFor(() =>
      expect(screen.getByTestId('sos-location-status')).toHaveTextContent(
        /مسموح/,
      ),
    );
    await sendSos(user);

    expect(
      await screen.findByText(
        'التنبيه اتبعت من غير موقع، لأن التطبيق مقدرش يحدد مكانك.',
      ),
    ).toBeTruthy();
    expect(api.sosLocations).toEqual([null]);
  });

  it('marks a last known fix as approximate on the confirmation screen', async () => {
    jest
      .mocked(Location.getCurrentPositionAsync)
      .mockRejectedValue(new Error('no fix'));
    jest
      .mocked(Location.getLastKnownPositionAsync)
      .mockResolvedValue(LAST_KNOWN_FIX);
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/help' });

    await sendSos(user);

    expect(
      await screen.findByText(
        'تم إرفاق آخر موقع معروف لفريق الرعاية، وهو موقع تقريبي.',
      ),
    ).toBeTruthy();
    expect(api.sosLocations[0]).toMatchObject({ source: 'last_known' });
  });
});

function alertWithLocation(
  location: AlertLocation | null,
  id = 'alert-gps-01',
): Alert {
  return {
    id,
    elderId: 'elder-fatima',
    deviceId: null,
    type: 'SOS',
    source: 'app',
    status: 'active',
    createdAt: '2026-11-22T08:00:00.000Z',
    acknowledgement: null,
    location,
  };
}

describe('caregiver alert location display', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the coordinates, accuracy and capture time with a Maps link', async () => {
    const openUrl = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(true as never);
    const user = userEvent.setup();
    await render(
      <AlertCard
        alert={alertWithLocation({
          latitude: 30.044419,
          longitude: 31.235712,
          accuracyM: 8,
          capturedAt: '2026-11-22T08:59:30.000Z',
          source: 'gps',
          isApproximate: false,
        })}
      />,
    );

    expect(
      screen.getByText('أحدث موقع متاح وقت التنبيه'),
    ).toBeTruthy();
    expect(screen.getByText(/30\.04442, 31\.23571/)).toBeTruthy();
    expect(screen.getByText(/دقة الموقع حوالي 8 متر/)).toBeTruthy();
    expect(screen.getByText(/اتسجل/)).toBeTruthy();

    await user.press(screen.getByTestId('open-location-alert-gps-01'));
    expect(openUrl).toHaveBeenCalledWith(
      'https://www.google.com/maps?q=30.044419,31.235712',
    );
    openUrl.mockRestore();
  });

  it('labels a last known fix as approximate', async () => {
    await render(
      <AlertCard
        alert={alertWithLocation({
          latitude: 30.1,
          longitude: 31.3,
          accuracyM: 120,
          capturedAt: '2026-11-22T08:40:00.000Z',
          source: 'last_known',
          isApproximate: true,
          status: 'stale',
          ageSeconds: 12 * 60,
        })}
      />,
    );

    expect(screen.getByText('آخر موقع معروف وقت التنبيه')).toBeTruthy();
    expect(screen.getByText(/موقع قديم أو تقريبي/)).toBeTruthy();
    expect(screen.getByText(/اتسجل من 12 دقيقة/)).toBeTruthy();
  });

  it('explains when the SOS was sent without a location', async () => {
    await render(
      <AlertCard alert={alertWithLocation(null, 'alert-no-location')} />,
    );

    expect(
      screen.getByText(
        'Location unavailable',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByTestId('open-location-alert-no-location'),
    ).toBeNull();
  });
});
