import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { DEMO_ELDER_ID } from '@/data/demoData';
import { ApiDeviceService } from '@/services/ApiDeviceService';
import { HttpEvivorApi } from '@/services/api/EvivorApi';
import type { FetchLike } from '@/services/api/ApiClient';
import type {
  WireDevice,
  WireElderProfile,
  WireReading,
} from '@/services/api/wire';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

const WIRE_ELDER: WireElderProfile = {
  id: DEMO_ELDER_ID,
  full_name: 'فاطمة الحسن',
  phone: '+201001400001',
  age_years: 78,
  date_of_birth: '1948-03-14',
  blood_type: 'A+',
  allergies: 'البنسلين',
  chronic_conditions: 'ضغط مرتفع وسكر',
  medical_notes: null,
  emergency_contact: { name: 'أمينة الحسن', phone: '+201001422310' },
};

const OLDER_READING: WireReading = {
  id: 'reading-live-01',
  recorded_at: '2026-12-24T17:45:00.000Z',
  heart_rate_bpm: 76,
  spo2_percent: 97,
  body_temperature_c: 36.6,
  source: 'device',
};

const LATEST_READING: WireReading = {
  id: 'reading-live-02',
  recorded_at: '2026-12-24T18:00:00.000Z',
  heart_rate_bpm: 82,
  spo2_percent: 96,
  body_temperature_c: 36.8,
  source: 'device',
};

const ZERO_PLACEHOLDER_READING: WireReading = {
  id: 'reading-zero-01',
  recorded_at: '2026-12-24T18:00:00.000Z',
  heart_rate_bpm: 0,
  spo2_percent: 0,
  body_temperature_c: null,
  source: 'device',
};

const ZERO_RAW_TEMPERATURE_READING: WireReading = {
  id: 'reading-zero-temperature-01',
  recorded_at: '2026-12-24T18:00:00.000Z',
  heart_rate_bpm: null,
  spo2_percent: null,
  body_temperature_c: 0,
  source: 'device',
};

const RAW_TEMPERATURE_READING: WireReading = {
  id: 'reading-raw-temperature-01',
  recorded_at: '2026-12-24T18:00:00.000Z',
  heart_rate_bpm: null,
  spo2_percent: null,
  body_temperature_c: 22.0,
  source: 'device',
};

function wireDevice(status: WireDevice['status']): WireDevice {
  return {
    id: 'dev-live-01',
    serial: 'EVV-DEMO-01',
    display_name: 'سوار EVIVor',
    model: 'EVIVor Pico 2 W',
    firmware_version: 'evivor-demo-1.0',
    battery_percent: 76,
    status,
    last_seen_at: '2026-12-24T17:45:34.000Z',
  };
}

function jsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ data }),
  } as unknown as Response;
}

interface LiveFixture {
  deviceStatus: 'online' | 'offline';
  readings: WireReading[];
  latestReading?: WireReading | null;
}

function createLiveBackend(fixture: LiveFixture) {
  const latestReading =
    fixture.latestReading !== undefined
      ? fixture.latestReading
      : (fixture.readings[fixture.readings.length - 1] ?? null);
  const fetchImpl: FetchLike = async (url) => {
    const path = url.split('?')[0].replace('https://api.evivor.test', '');
    switch (path) {
      case '/api/v1/caregivers/me/elders':
        return jsonResponse({
          elders: [
            {
              id: DEMO_ELDER_ID,
              full_name: WIRE_ELDER.full_name,
              age_years: WIRE_ELDER.age_years,
              linked_at: '2026-11-01T10:00:00.000Z',
              device_status: fixture.deviceStatus,
              active_alert_count: 0,
            },
          ],
        });
      case '/api/v1/overview':
        return jsonResponse({
          elder: WIRE_ELDER,
          device: wireDevice(fixture.deviceStatus),
          latest_reading: latestReading,
          active_alert_count: 0,
          care_team: [],
          units: {
            heart_rate_bpm: 'bpm',
            spo2_percent: 'percent',
            body_temperature_c: 'degrees_celsius',
          },
          server_time: '2026-12-24T18:01:00.000Z',
        });
      case '/api/v1/alerts':
        return jsonResponse({ alerts: [] });
      case '/api/v1/readings':
        return jsonResponse({ readings: fixture.readings });
      default:
        throw new Error(`Unexpected API request in vitals test: ${path}`);
    }
  };
  const api = new HttpEvivorApi('https://api.evivor.test', fetchImpl);
  api.setTokens({ accessToken: 'test-access', refreshToken: 'test-refresh' });
  return { api, deviceService: new ApiDeviceService(api) };
}

async function startLiveApp(
  fixture: LiveFixture,
  initialUrl = '/caregiver',
) {
  const backend = createLiveBackend(fixture);
  await setUpServices({
    account: CAREGIVER_ACCOUNT,
    seedElder: DEMO_ELDER_ID,
    deviceService: backend.deviceService,
  });
  await renderRouter('./src/app', { initialUrl });
  return backend;
}

describe('live device vitals', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('maps online status and every reading field from the API wire payload', async () => {
    const { deviceService } = createLiveBackend({
      deviceStatus: 'online',
      readings: [OLDER_READING, LATEST_READING],
    });

    const snapshot = await deviceService.getCareSnapshot(DEMO_ELDER_ID);

    expect(snapshot.device?.status).toBe('connected');
    expect(snapshot.isDemo).toBe(false);
    expect(snapshot.latestReading).toEqual({
      id: 'reading-live-02',
      recordedAt: '2026-12-24T18:00:00.000Z',
      heartRateBpm: 82,
      spo2Percent: 96,
      bodyTemperatureC: 36.8,
      source: 'device',
    });
    expect(snapshot.readings).toEqual([
      {
        id: 'reading-live-01',
        recordedAt: '2026-12-24T17:45:00.000Z',
        heartRateBpm: 76,
        spo2Percent: 97,
        bodyTemperatureC: 36.6,
        source: 'device',
      },
      {
        id: 'reading-live-02',
        recordedAt: '2026-12-24T18:00:00.000Z',
        heartRateBpm: 82,
        spo2Percent: 96,
        bodyTemperatureC: 36.8,
        source: 'device',
      },
    ]);
  });

  it('shows the device online and a clear waiting state when there are no readings', async () => {
    await startLiveApp({ deviceStatus: 'online', readings: [] });

    expect(
      await screen.findByText('مستنيين قراءات حقيقية من السوار'),
    ).toBeTruthy();
    expect(screen.getByTestId('device-status-label')).toHaveTextContent('متصل');
    expect(screen.getByTestId('waiting-for-readings')).toBeTruthy();
    expect(
      screen.getByText(
        'السوار متصل، في انتظار قراءات حقيقية من الحساسات.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('لسه مفيش قراءات متسجلة')).toBeTruthy();
    expect(screen.queryByLabelText(/^النبض /)).toBeNull();
    expect(screen.queryByTestId('demo-badge')).toBeNull();
    expect(screen.queryByText(/قراءة تجريبية/)).toBeNull();
  });

  it('reflects an offline device while still waiting for real readings', async () => {
    await startLiveApp({ deviceStatus: 'offline', readings: [] });

    expect(
      await screen.findByText('مستنيين قراءات حقيقية من السوار'),
    ).toBeTruthy();
    expect(screen.getByTestId('device-status-label')).toHaveTextContent(
      'مش متصل',
    );
    expect(
      screen.getByText(
        'السوار مش متصل دلوقتي، وأول ما يرجع يبعت قراءة حقيقية هتظهر هنا.',
      ),
    ).toBeTruthy();
  });

  it('shows actual API vital values on the dashboard when readings are present', async () => {
    await startLiveApp({
      deviceStatus: 'online',
      readings: [OLDER_READING, LATEST_READING],
    });

    expect(await screen.findByLabelText('النبض 82.')).toBeTruthy();
    expect(
      screen.getByLabelText('نسبة الأكسجين 96 في المية.'),
    ).toBeTruthy();
    expect(
      screen.getByLabelText('حرارة المستشعر الخام 36.80 درجة مئوية.'),
    ).toBeTruthy();
    expect(screen.getByText('82')).toBeTruthy();
    expect(screen.getByText('96')).toBeTruthy();
    expect(screen.getByText('36.80')).toBeTruthy();
    expect(screen.getByTestId('device-status-label')).toHaveTextContent('متصل');
    expect(screen.getByText(/^آخر قراءة /)).toBeTruthy();
    expect(screen.queryByTestId('waiting-for-readings')).toBeNull();
    expect(screen.queryByTestId('demo-badge')).toBeNull();
    expect(screen.queryByText(/قراءة تجريبية/)).toBeNull();
  });

  it('shows the empty history state instead of placeholder readings', async () => {
    await startLiveApp(
      { deviceStatus: 'online', readings: [] },
      '/caregiver/history',
    );

    expect(await screen.findByText('مفيش قراءات للفترة دي')).toBeTruthy();
    expect(
      screen.getByText('أول ما السوار يبعت قراءات في الفترة دي هتظهر هنا.'),
    ).toBeTruthy();
    expect(screen.queryByText('تطور آخر 12 ساعة')).toBeNull();
    expect(screen.queryByText('قراءات حقيقية')).toBeNull();
  });

  it('shows actual API readings in history with the live label and table values', async () => {
    await startLiveApp(
      { deviceStatus: 'online', readings: [OLDER_READING, LATEST_READING] },
      '/caregiver/history',
    );

    expect(await screen.findByText('تطور آخر 12 ساعة')).toBeTruthy();
    expect(screen.getByText('قراءات حقيقية')).toBeTruthy();
    expect(screen.queryByText('مفيش قراءات للفترة دي')).toBeNull();
    expect(screen.queryByText(/القراءات اللي هنا تجريبية/)).toBeNull();
    expect(
      screen.getByLabelText(
        'تطور نبض القلب على 2 قراءة. الأقل 76 نبضة/د والأعلى 82 نبضة/د.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('79 نبضة/د')).toBeTruthy();
    expect(screen.getByText('76 نبضة/د')).toBeTruthy();
    expect(screen.getByText('82 نبضة/د')).toBeTruthy();
    expect(screen.getByText('96%')).toBeTruthy();
    expect(screen.getByText('36.80°')).toBeTruthy();
    expect(screen.getByText('97%')).toBeTruthy();
    expect(screen.getByText('36.60°')).toBeTruthy();
    expect(screen.getByText(/كل عمود قراءة مسجلة\./)).toBeTruthy();
  });

  it('never presents zero placeholders as real measurements', async () => {
    await startLiveApp({
      deviceStatus: 'online',
      readings: [ZERO_PLACEHOLDER_READING],
    });

    expect(
      await screen.findByTestId('waiting-for-readings'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('النبض 0.')).toBeNull();
    expect(screen.queryByLabelText('نسبة الأكسجين 0 في المية.')).toBeNull();
    expect(screen.queryByLabelText(/حرارة المستشعر الخام/)).toBeNull();
  });

  it('displays a raw 22.00 C sensor reading from the API', async () => {
    await startLiveApp({
      deviceStatus: 'online',
      readings: [RAW_TEMPERATURE_READING],
    });

    expect(
      await screen.findByLabelText('حرارة المستشعر الخام 22.00 درجة مئوية.'),
    ).toBeTruthy();
    expect(screen.getByText('22.00')).toBeTruthy();
    expect(screen.queryByTestId('waiting-for-readings')).toBeNull();
  });

  it('does not treat a genuine zero-degree raw sensor reading as a placeholder', async () => {
    await startLiveApp({
      deviceStatus: 'online',
      readings: [ZERO_RAW_TEMPERATURE_READING],
    });

    expect(
      await screen.findByLabelText('حرارة المستشعر الخام 0.00 درجة مئوية.'),
    ).toBeTruthy();
    expect(screen.getByText('0.00')).toBeTruthy();
    expect(screen.queryByTestId('waiting-for-readings')).toBeNull();
  });

  it('treats zero placeholders as empty in history', async () => {
    await startLiveApp(
      {
        deviceStatus: 'online',
        readings: [ZERO_PLACEHOLDER_READING],
      },
      '/caregiver/history',
    );

    expect(await screen.findByText('مفيش قراءات للفترة دي')).toBeTruthy();
    expect(screen.queryByText('تطور آخر 12 ساعة')).toBeNull();
  });
});
