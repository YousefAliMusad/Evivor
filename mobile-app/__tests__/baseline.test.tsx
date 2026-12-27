import { screen, userEvent, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { DEMO_ELDER_ID } from '@/data/demoData';
import { type FetchLike } from '@/services/api/ApiClient';
import { HttpEvivorApi } from '@/services/api/EvivorApi';
import {
  CAREGIVER_ACCOUNT,
  ELDER_ACCOUNT,
  FakeEvivorApi,
  TEST_TOKENS,
} from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';
import type { BaselineProfile, BaselineStatus } from '@/types/models';

// Router renders are heavy in this suite; give each case room to settle.
jest.setTimeout(30_000);

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function wireSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    elder_id: 'elder-1',
    activity: 'walking',
    status: 'active',
    target_samples: 300,
    received_samples: 0,
    consent_version: 'baseline-consent-v1',
    created_at: '2026-01-01T00:00:00Z',
    started_at: '2026-01-01T00:00:00Z',
    expires_at: '2026-01-01T00:30:00Z',
    completed_at: null,
    ...overrides,
  };
}

function wireProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    elder_id: 'elder-1',
    version: 1,
    status: 'active',
    activity: 'walking',
    samples_used: 300,
    algorithm_version: 'v1',
    computed_at: '2026-01-01T00:05:00Z',
    summary: { samples: 300, channels: { ax: { count: 300, mean: 0, std: 1, min: -2, max: 2 } } },
    ...overrides,
  };
}

function activeProfile(version: number, activity: BaselineProfile['activity']): BaselineProfile {
  return {
    id: `p${version}`,
    elderId: 'elder-fatima',
    version,
    status: 'active',
    activity,
    samplesUsed: 300,
    algorithmVersion: 'v1',
    computedAt: '2026-01-01T00:05:00Z',
    summary: { samples: 300, channels: {} },
  };
}

describe('baseline API contract (HttpEvivorApi)', () => {
  it('reads baseline status for a caregiver with an explicit elder_id', async () => {
    const calls: Array<{ url: string; method?: string; auth?: string }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({
        url,
        method: init?.method,
        auth: (init?.headers as Record<string, string> | undefined)?.Authorization,
      });
      return jsonResponse(200, {
        data: {
          status: 'collecting',
          current_session: wireSession(),
          profiles: [],
          activities_covered: [],
          allowed_activities: ['standing', 'sitting', 'walking', 'sit_stand', 'daily'],
          algorithm_version: 'v1',
        },
      });
    };
    const api = new HttpEvivorApi('http://test', fetchImpl);
    api.setTokens(TEST_TOKENS);

    const status = await api.getBaseline('elder-1');

    expect(calls[0].url).toBe('http://test/api/v1/baseline?elder_id=elder-1');
    expect(calls[0].method).toBe('GET');
    expect(calls[0].auth).toBe('Bearer access-token');
    expect(status.status).toBe('collecting');
    expect(status.currentSession?.activity).toBe('walking');
    expect(status.currentSession?.targetSamples).toBe(300);
  });

  it('starts a session with the backend body and maps the response', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({
        url,
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return jsonResponse(201, {
        data: { session: wireSession(), allowed_activities: ['walking'] },
      });
    };
    const api = new HttpEvivorApi('http://test', fetchImpl);
    api.setTokens(TEST_TOKENS);

    const session = await api.startBaselineSession({
      activity: 'walking',
      consentVersion: 'baseline-consent-v1',
      elderId: 'elder-1',
    });

    expect(calls[0].url).toBe('http://test/api/v1/baseline/sessions?elder_id=elder-1');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toEqual({
      activity: 'walking',
      consent_version: 'baseline-consent-v1',
    });
    expect(session.id).toBe('s1');
    expect(session.status).toBe('active');
  });

  it('completes and cancels a session through the exact backend routes', async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes('/complete')) {
        return jsonResponse(200, {
          data: { session: wireSession({ status: 'completed' }), profile: wireProfile() },
        });
      }
      return jsonResponse(200, { data: { session: wireSession({ status: 'cancelled' }) } });
    };
    const api = new HttpEvivorApi('http://test', fetchImpl);
    api.setTokens(TEST_TOKENS);

    const completed = await api.completeBaselineSession('s1', 'elder-1');
    const cancelled = await api.cancelBaselineSession('s1', 'elder-1');

    expect(calls).toEqual([
      'http://test/api/v1/baseline/sessions/s1/complete?elder_id=elder-1',
      'http://test/api/v1/baseline/sessions/s1/cancel?elder_id=elder-1',
    ]);
    expect(completed.profile.version).toBe(1);
    expect(completed.session.status).toBe('completed');
    expect(cancelled.status).toBe('cancelled');
  });
});

describe('baseline domain behaviour (FakeEvivorApi)', () => {
  function signedInApi(): FakeEvivorApi {
    const api = new FakeEvivorApi();
    api.setTokens(TEST_TOKENS);
    return api;
  }

  it('requires authentication before any baseline read', async () => {
    const api = new FakeEvivorApi();
    await expect(api.getBaseline()).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('rejects starting a session without a consent version', async () => {
    const api = signedInApi();
    await expect(
      api.startBaselineSession({ activity: 'walking', consentVersion: '' }),
    ).rejects.toMatchObject({ code: 'consent_required' });
    expect(api.startedBaselineActivities).toEqual([]);
  });

  it('never completes a session that has no genuine device windows', async () => {
    const api = signedInApi();
    const session = await api.startBaselineSession({
      activity: 'walking',
      consentVersion: 'baseline-consent-v1',
    });

    await expect(api.completeBaselineSession(session.id)).rejects.toMatchObject({
      code: 'baseline_samples_insufficient',
    });
    // The session is still open and no profile was invented.
    expect(api.baselineStatus.currentSession?.id).toBe(session.id);
    expect(api.baselineStatus.profiles).toEqual([]);
  });

  it('creates a new version on recalibration and supersedes the previous profile', async () => {
    const api = signedInApi();

    const first = await api.startBaselineSession({
      activity: 'walking',
      consentVersion: 'baseline-consent-v1',
    });
    // Simulate genuine device windows arriving from the wearable.
    api.baselineStatus.currentSession!.receivedSamples = 300;
    const firstComplete = await api.completeBaselineSession(first.id);
    expect(firstComplete.profile.version).toBe(1);

    const second = await api.startBaselineSession({
      activity: 'walking',
      consentVersion: 'baseline-consent-v1',
    });
    api.baselineStatus.currentSession!.receivedSamples = 320;
    const secondComplete = await api.completeBaselineSession(second.id);
    expect(secondComplete.profile.version).toBe(2);

    const status = await api.getBaseline();
    expect(status.profiles).toHaveLength(2);
    const versions = status.profiles.map((p) => [p.version, p.status]);
    expect(versions).toEqual([
      [1, 'superseded'],
      [2, 'active'],
    ]);
  });

  it('cancels an active session without touching stored profiles', async () => {
    const api = signedInApi();
    const session = await api.startBaselineSession({
      activity: 'sitting',
      consentVersion: 'baseline-consent-v1',
    });

    const cancelled = await api.cancelBaselineSession(session.id);

    expect(cancelled.status).toBe('cancelled');
    const status = await api.getBaseline();
    expect(status.currentSession).toBeNull();
    expect(status.profiles).toEqual([]);
  });
});

describe('personal baseline hidden from the demo flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not show the baseline section in caregiver settings', async () => {
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver/settings' });

    expect(await screen.findByText('عن EVIVor')).toBeTruthy();
    expect(screen.queryByText('المعايرة الشخصية')).toBeNull();
    expect(screen.queryByTestId('baseline-recalibrate')).toBeNull();
  });

  it('does not show a baseline link on the elder home', async () => {
    await setUpServices({ account: ELDER_ACCOUNT });
    await renderRouter('./src/app', { initialUrl: '/elder' });

    expect(await screen.findByTestId('elder-sos')).toBeTruthy();
    expect(screen.queryByTestId('elder-baseline-link')).toBeNull();
    expect(screen.queryByText('معايرة الحركة')).toBeNull();
  });
});

describe('elder baseline consent and calibration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks starting until consent is given, then starts the chosen activity', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/baseline' });

    expect(await screen.findByText('معايرة الحركة')).toBeTruthy();

    // Consent is required: the start action stays disabled.
    expect(screen.getByTestId('baseline-start')).toBeDisabled();

    await user.press(screen.getByTestId('baseline-activity-walking'));
    expect(screen.getByTestId('baseline-start')).toBeDisabled();
    expect(api.startedBaselineActivities).toEqual([]);

    await user.press(screen.getByTestId('baseline-consent'));
    await waitFor(() =>
      expect(screen.getByTestId('baseline-start')).not.toBeDisabled(),
    );
    await user.press(screen.getByTestId('baseline-start'));

    await waitFor(() => expect(api.startedBaselineActivities).toEqual(['walking']));
    expect(api.baselineConsentVersions).toEqual(['baseline-consent-v1']);
    // Real device data has not arrived, so the app says so honestly.
    expect(await screen.findByText('مستني بيانات السوار')).toBeTruthy();
    expect(screen.getByTestId('baseline-device-waiting')).toBeTruthy();
  });

  it('never shows demo markers or fabricated data in the baseline flow', async () => {
    await setUpServices({ account: ELDER_ACCOUNT });
    await renderRouter('./src/app', { initialUrl: '/elder/baseline' });

    await screen.findByText('معايرة الحركة');
    expect(screen.queryByText('بيانات تجريبية')).toBeNull();
    expect(screen.queryByTestId('demo-badge')).toBeNull();
  });

  it('lists previous versions when recalibration history exists', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const status: BaselineStatus = {
      status: 'ready',
      currentSession: null,
      profiles: [
        { ...activeProfile(1, 'walking'), status: 'superseded' },
        activeProfile(2, 'standing'),
      ],
      activitiesCovered: ['walking', 'standing'],
      allowedActivities: ['standing', 'sitting', 'walking', 'sit_stand', 'daily'],
      algorithmVersion: 'v1',
    };
    api.baselineStatus = status;
    await renderRouter('./src/app', { initialUrl: '/elder/baseline' });

    expect(await screen.findByText('معايرتك جاهزة')).toBeTruthy();
    expect(screen.getByText(/v1/)).toBeTruthy();
    expect(screen.getByText(/v2/)).toBeTruthy();
  });

  it('cancels an active session and confirms it in Arabic', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.setTokens(TEST_TOKENS);
    await api.startBaselineSession({
      activity: 'sitting',
      consentVersion: 'baseline-consent-v1',
    });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/baseline' });

    await user.press(await screen.findByTestId('baseline-cancel'));
    expect(
      await screen.findByText('اتلغت المعايرة، ومفيش حاجة اتغيرت.'),
    ).toBeTruthy();
    const status = await api.getBaseline();
    expect(status.currentSession).toBeNull();
  });
});
