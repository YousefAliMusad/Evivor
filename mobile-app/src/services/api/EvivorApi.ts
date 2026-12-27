import {
  ApiClient,
  type FetchLike,
  type TokenPair,
} from '@/services/api/ApiClient';
import {
  toAccount,
  toAlert,
  toBaselineProfile,
  toBaselineSession,
  toBaselineStatus,
  toCaregiver,
  toCreatedInvitation,
  toDevice,
  toElderProfile,
  toInvitation,
  toLinkedElder,
  toReading,
  type WireAccount,
  type WireAlert,
  type WireBaselineProfile,
  type WireBaselineSession,
  type WireBaselineStatus,
  type WireCaregiver,
  type WireDevice,
  type WireElderProfile,
  type WireInvitation,
  type WireLinkedElder,
  type WireReading,
} from '@/services/api/wire';
import type {
  Account,
  Alert,
  BaselineActivity,
  BaselineProfile,
  BaselineSession,
  BaselineStatus,
  Caregiver,
  CreatedInvitation,
  Device,
  ElderlyProfile,
  Invitation,
  LinkedElder,
  VitalReading,
} from '@/types/models';

export interface AuthResult {
  account: Account;
  elderProfile: ElderlyProfile | null;
  tokens: TokenPair;
}

export interface ElderProfileInput {
  ageYears?: number;
  dateOfBirth?: string;
  bloodType?: string;
  allergies?: string;
  chronicConditions?: string;
  medicalNotes?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}

export type RegisterInput =
  | {
      role: 'caregiver';
      fullName: string;
      phone: string;
      password: string;
      email?: string;
      avatarUrl?: string;
    }
  | {
      role: 'elder';
      fullName: string;
      phone: string;
      password: string;
      profile: ElderProfileInput;
    };

export interface Overview {
  profile: ElderlyProfile;
  device: Device | null;
  latestReading: VitalReading | null;
  activeAlertCount: number;
  caregivers: Caregiver[];
  serverTime: string;
}

export type RedeemInput = { token: string } | { code: string };

export interface SosLocationInput {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  capturedAt: string;
  source: 'gps' | 'last_known';
}

export interface SosResult {
  alert: Alert;
  notifiedCaregivers: number;
}

export interface CurrentInvitation {
  invitation: Invitation | null;
  serverTime: string;
}

export interface StartBaselineSessionInput {
  activity: BaselineActivity;
  consentVersion: string;
  targetSamples?: number;
  elderId?: string;
}

export interface CompletedBaseline {
  session: BaselineSession;
  profile: BaselineProfile;
}

export type TokensListener = (tokens: TokenPair | null) => void;

export interface EvivorApi {
  setTokens(tokens: TokenPair | null): void;
  getTokens(): TokenPair | null;
  subscribeTokens(listener: TokensListener): () => void;

  register(input: RegisterInput): Promise<AuthResult>;
  login(phone: string, password: string): Promise<AuthResult>;
  logout(pushToken: string | null): Promise<void>;
  me(): Promise<{ account: Account; elderProfile: ElderlyProfile | null }>;

  listElders(): Promise<LinkedElder[]>;
  redeemInvitation(input: RedeemInput): Promise<{ id: string; fullName: string }>;
  getOverview(elderId?: string): Promise<Overview>;
  listAlerts(elderId?: string): Promise<Alert[]>;
  listReadings(elderId?: string, hours?: number): Promise<VitalReading[]>;
  acknowledgeAlert(alertId: string): Promise<Alert>;

  listMyCaregivers(): Promise<Caregiver[]>;
  removeCaregiver(caregiverId: string): Promise<void>;
  registerElderLocation(location: SosLocationInput): Promise<void>;
  claimElderDevice(serial: string, apiKey: string): Promise<Device>;
  sendSos(location?: SosLocationInput | null): Promise<SosResult>;
  createInvitation(): Promise<CreatedInvitation>;
  getCurrentInvitation(): Promise<CurrentInvitation>;
  cancelInvitation(): Promise<void>;

  registerPushToken(token: string): Promise<void>;
  unregisterPushToken(token: string): Promise<void>;

  getBaseline(elderId?: string): Promise<BaselineStatus>;
  startBaselineSession(input: StartBaselineSessionInput): Promise<BaselineSession>;
  completeBaselineSession(
    sessionId: string,
    elderId?: string,
  ): Promise<CompletedBaseline>;
  cancelBaselineSession(
    sessionId: string,
    elderId?: string,
  ): Promise<BaselineSession>;
}

interface WireAuth {
  user: WireAccount;
  elder_profile?: WireElderProfile;
  tokens: { access_token: string; refresh_token: string };
}

function elderQuery(elderId?: string) {
  return elderId ? { elder_id: elderId } : {};
}

function compact<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, item]) => item !== undefined && item !== '',
    ),
  ) as Partial<T>;
}

export class HttpEvivorApi implements EvivorApi {
  private readonly listeners = new Set<TokensListener>();
  private readonly client: ApiClient;

  constructor(baseUrl: string, fetchImpl?: FetchLike) {
    this.client = new ApiClient({
      baseUrl,
      fetchImpl,
      onTokensChanged: (tokens) => {
        this.listeners.forEach((listener) => listener(tokens));
      },
    });
  }

  setTokens(tokens: TokenPair | null): void {
    this.client.setTokens(tokens, false);
  }

  getTokens(): TokenPair | null {
    return this.client.getTokens();
  }

  subscribeTokens(listener: TokensListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private adoptAuth(data: WireAuth): AuthResult {
    const tokens = this.client.adoptWireTokens(data.tokens);
    return {
      account: toAccount(data.user),
      elderProfile: data.elder_profile
        ? toElderProfile(data.elder_profile)
        : null,
      tokens,
    };
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const body =
      input.role === 'caregiver'
        ? compact({
            role: input.role,
            full_name: input.fullName,
            phone: input.phone,
            password: input.password,
            email: input.email,
            avatar_url: input.avatarUrl,
          })
        : {
            role: input.role,
            full_name: input.fullName,
            phone: input.phone,
            password: input.password,
            profile: compact({
              age_years: input.profile.ageYears,
              date_of_birth: input.profile.dateOfBirth,
              blood_type: input.profile.bloodType,
              allergies: input.profile.allergies,
              chronic_conditions: input.profile.chronicConditions,
              medical_notes: input.profile.medicalNotes,
              emergency_contact_name: input.profile.emergencyContactName,
              emergency_contact_phone: input.profile.emergencyContactPhone,
            }),
          };
    const data = await this.client.request<WireAuth>(
      'POST',
      '/api/v1/auth/register',
      { body, auth: false },
    );
    return this.adoptAuth(data);
  }

  async login(phone: string, password: string): Promise<AuthResult> {
    const data = await this.client.request<WireAuth>(
      'POST',
      '/api/v1/auth/login',
      { body: { phone, password }, auth: false },
    );
    return this.adoptAuth(data);
  }

  async logout(pushToken: string | null): Promise<void> {
    try {
      await this.client.request('POST', '/api/v1/auth/logout', {
        body: pushToken ? { push_token: pushToken } : {},
      });
    } finally {
      this.client.setTokens(null, false);
    }
  }

  async me() {
    const data = await this.client.request<Omit<WireAuth, 'tokens'>>(
      'GET',
      '/api/v1/auth/me',
    );
    return {
      account: toAccount(data.user),
      elderProfile: data.elder_profile
        ? toElderProfile(data.elder_profile)
        : null,
    };
  }

  async listElders(): Promise<LinkedElder[]> {
    const data = await this.client.request<{ elders: WireLinkedElder[] }>(
      'GET',
      '/api/v1/caregivers/me/elders',
    );
    return data.elders.map(toLinkedElder);
  }

  async redeemInvitation(input: RedeemInput) {
    const data = await this.client.request<{
      elder: { id: string; full_name: string };
    }>('POST', '/api/v1/pairing/redeem', { body: input });
    return { id: data.elder.id, fullName: data.elder.full_name };
  }

  async getOverview(elderId?: string): Promise<Overview> {
    const data = await this.client.request<{
      elder: WireElderProfile;
      device: WireDevice | null;
      latest_reading: WireReading | null;
      active_alert_count: number;
      care_team: WireCaregiver[];
      server_time: string;
    }>('GET', '/api/v1/overview', { query: elderQuery(elderId) });
    return {
      profile: toElderProfile(data.elder),
      device: toDevice(data.device),
      latestReading: data.latest_reading ? toReading(data.latest_reading) : null,
      activeAlertCount: data.active_alert_count,
      caregivers: data.care_team.map(toCaregiver),
      serverTime: data.server_time,
    };
  }

  async listAlerts(elderId?: string): Promise<Alert[]> {
    const data = await this.client.request<{ alerts: WireAlert[] }>(
      'GET',
      '/api/v1/alerts',
      { query: { ...elderQuery(elderId), status: 'all', limit: 50 } },
    );
    return data.alerts.map(toAlert);
  }

  async listReadings(elderId?: string, hours = 12): Promise<VitalReading[]> {
    const data = await this.client.request<{ readings: WireReading[] }>(
      'GET',
      '/api/v1/readings',
      { query: { ...elderQuery(elderId), hours } },
    );
    return data.readings.map(toReading);
  }

  async acknowledgeAlert(alertId: string): Promise<Alert> {
    const data = await this.client.request<{ alert: WireAlert }>(
      'POST',
      `/api/v1/alerts/${encodeURIComponent(alertId)}/acknowledge`,
    );
    return toAlert(data.alert);
  }

  async listMyCaregivers(): Promise<Caregiver[]> {
    const data = await this.client.request<{ caregivers: WireCaregiver[] }>(
      'GET',
      '/api/v1/elders/me/caregivers',
    );
    return data.caregivers.map(toCaregiver);
  }

  async removeCaregiver(caregiverId: string): Promise<void> {
    await this.client.request(
      'DELETE',
      `/api/v1/elders/me/caregivers/${encodeURIComponent(caregiverId)}`,
    );
  }

  async registerElderLocation(location: SosLocationInput): Promise<void> {
    await this.client.request('POST', '/api/v1/elders/me/location', {
      body: {
        location: {
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy_m: location.accuracyM,
          captured_at: location.capturedAt,
          source: location.source,
        },
      },
    });
  }

  async claimElderDevice(serial: string, apiKey: string): Promise<Device> {
    const data = await this.client.request<{ device: WireDevice }>(
      'POST',
      '/api/v1/elders/me/device',
      { body: { serial, api_key: apiKey } },
    );
    return toDevice(data.device)!;
  }

  async sendSos(location?: SosLocationInput | null): Promise<SosResult> {
    const data = await this.client.request<{
      alert: WireAlert;
      notification: { caregivers: number } | null;
    }>('POST', '/api/v1/elders/me/sos', {
      body: location
        ? {
            location: {
              latitude: location.latitude,
              longitude: location.longitude,
              accuracy_m: location.accuracyM,
              captured_at: location.capturedAt,
              source: location.source,
            },
          }
        : undefined,
    });
    return {
      alert: toAlert(data.alert),
      notifiedCaregivers: data.notification?.caregivers ?? 0,
    };
  }

  async createInvitation(): Promise<CreatedInvitation> {
    const data = await this.client.request<Parameters<typeof toCreatedInvitation>[0]>(
      'POST',
      '/api/v1/pairing/invitations',
    );
    return toCreatedInvitation(data);
  }

  async getCurrentInvitation(): Promise<CurrentInvitation> {
    const data = await this.client.request<{
      invitation: WireInvitation | null;
      server_time: string;
    }>('GET', '/api/v1/pairing/invitations/current');
    return {
      invitation: data.invitation ? toInvitation(data.invitation) : null,
      serverTime: data.server_time,
    };
  }

  async cancelInvitation(): Promise<void> {
    await this.client.request('DELETE', '/api/v1/pairing/invitations/current');
  }

  async registerPushToken(token: string): Promise<void> {
    await this.client.request('POST', '/api/v1/push-tokens', {
      body: { token, platform: 'android' },
    });
  }

  async unregisterPushToken(token: string): Promise<void> {
    await this.client.request('DELETE', '/api/v1/push-tokens', {
      body: { token },
    });
  }

  async getBaseline(elderId?: string): Promise<BaselineStatus> {
    const data = await this.client.request<WireBaselineStatus>(
      'GET',
      '/api/v1/baseline',
      { query: elderQuery(elderId) },
    );
    return toBaselineStatus(data);
  }

  async startBaselineSession(
    input: StartBaselineSessionInput,
  ): Promise<BaselineSession> {
    const data = await this.client.request<{ session: WireBaselineSession }>(
      'POST',
      '/api/v1/baseline/sessions',
      {
        body: compact({
          activity: input.activity,
          consent_version: input.consentVersion,
          target_samples: input.targetSamples,
        }),
        query: elderQuery(input.elderId),
      },
    );
    return toBaselineSession(data.session);
  }

  async completeBaselineSession(
    sessionId: string,
    elderId?: string,
  ): Promise<CompletedBaseline> {
    const data = await this.client.request<{
      session: WireBaselineSession;
      profile: WireBaselineProfile;
    }>(
      'POST',
      `/api/v1/baseline/sessions/${encodeURIComponent(sessionId)}/complete`,
      { query: elderQuery(elderId) },
    );
    return {
      session: toBaselineSession(data.session),
      profile: toBaselineProfile(data.profile),
    };
  }

  async cancelBaselineSession(
    sessionId: string,
    elderId?: string,
  ): Promise<BaselineSession> {
    const data = await this.client.request<{ session: WireBaselineSession }>(
      'POST',
      `/api/v1/baseline/sessions/${encodeURIComponent(sessionId)}/cancel`,
      { query: elderQuery(elderId) },
    );
    return toBaselineSession(data.session);
  }
}
