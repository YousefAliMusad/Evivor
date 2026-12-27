import { createDemoSnapshot } from '@/data/demoData';
import { ApiError, type TokenPair } from '@/services/api/ApiClient';
import type {
  AuthResult,
  CompletedBaseline,
  CurrentInvitation,
  EvivorApi,
  Overview,
  RedeemInput,
  RegisterInput,
  SosLocationInput,
  SosResult,
  StartBaselineSessionInput,
  TokensListener,
} from '@/services/api/EvivorApi';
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

export const BASELINE_ACTIVITIES: BaselineActivity[] = [
  'standing',
  'sitting',
  'walking',
  'sit_stand',
  'daily',
];

export function emptyBaselineStatus(): BaselineStatus {
  return {
    status: 'none',
    currentSession: null,
    profiles: [],
    activitiesCovered: [],
    allowedActivities: [...BASELINE_ACTIVITIES],
    algorithmVersion: 'v1',
  };
}

export const CAREGIVER_ACCOUNT: Account = {
  id: 'cg-amina',
  role: 'caregiver',
  fullName: 'أمينة الحسن',
  phone: '+201001422310',
  email: null,
};

export const ELDER_ACCOUNT: Account = {
  id: 'elder-fatima',
  role: 'elder',
  fullName: 'فاطمة الحسن',
  phone: '+201001400001',
  email: null,
};

export const TEST_PASSWORD = 'secret123';
export const TEST_TOKENS: TokenPair = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
};

function canonicalPhone(phone: string): string {
  const digits = phone.replace(/[\s()-]/g, '');
  if (digits.startsWith('+20')) {
    return digits;
  }
  if (digits.startsWith('01')) {
    return `+20${digits.slice(1)}`;
  }
  return digits;
}

function iso(): string {
  return new Date().toISOString();
}

export class FakeEvivorApi implements EvivorApi {
  tokens: TokenPair | null = null;
  account: Account;
  elderProfile: ElderlyProfile;
  device: Device | null;
  elders: LinkedElder[];
  alerts: Alert[];
  readings: VitalReading[];
  caregivers: Caregiver[];

  invitation: Invitation | null = null;
  invitationCode = 'ABCD2345';
  invitationToken = 'pair-token-abc';
  redeemFailure: Error | null = null;

  loginCalls: string[] = [];
  redeemInputs: RedeemInput[] = [];
  removedCaregiverIds: string[] = [];
  acknowledgedAlertIds: string[] = [];
  sosCalls = 0;
  sosLocations: (SosLocationInput | null)[] = [];
  cancelCalls = 0;
  pushTokens: string[] = [];

  baselineStatus: BaselineStatus = emptyBaselineStatus();
  baselineSeq = 0;
  baselineFailure: Error | null = null;
  startedBaselineActivities: BaselineActivity[] = [];
  baselineConsentVersions: string[] = [];

  private readonly listeners = new Set<TokensListener>();

  constructor(options: { account?: Account } = {}) {
    const snapshot = createDemoSnapshot();
    this.account = options.account ?? CAREGIVER_ACCOUNT;
    this.elderProfile = snapshot.profile;
    this.device = snapshot.device;
    this.elders = [
      {
        id: snapshot.profile.id,
        fullName: snapshot.profile.fullName,
        age: snapshot.profile.age,
        linkedAt: snapshot.generatedAt,
        deviceStatus: 'connected',
        activeAlertCount: snapshot.alerts.filter(
          (alert) => alert.status === 'active',
        ).length,
      },
    ];
    this.alerts = snapshot.alerts;
    this.readings = snapshot.readings;
    this.caregivers = snapshot.caregivers;
  }

  setTokens(tokens: TokenPair | null): void {
    this.tokens = tokens;
  }

  getTokens(): TokenPair | null {
    return this.tokens;
  }

  subscribeTokens(listener: TokensListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(tokens: TokenPair | null): void {
    this.setTokens(tokens);
    this.listeners.forEach((listener) => listener(tokens));
  }

  async login(phone: string, password: string): Promise<AuthResult> {
    this.loginCalls.push(phone);
    const normalized = canonicalPhone(phone);
    const account =
      normalized === CAREGIVER_ACCOUNT.phone
        ? CAREGIVER_ACCOUNT
        : normalized === ELDER_ACCOUNT.phone
          ? ELDER_ACCOUNT
          : null;
    if (!account || password !== TEST_PASSWORD) {
      throw new ApiError('invalid_credentials', 'Invalid credentials', 401);
    }
    this.account = account;
    this.emit(TEST_TOKENS);
    return {
      account,
      elderProfile: account.role === 'elder' ? this.elderProfile : null,
      tokens: TEST_TOKENS,
    };
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const phone = canonicalPhone(input.phone);
    const taken =
      phone === CAREGIVER_ACCOUNT.phone || phone === ELDER_ACCOUNT.phone;
    if (taken) {
      throw new ApiError('phone_taken', 'Phone already registered', 409);
    }
    const account: Account = {
      id: 'user-new',
      role: input.role,
      fullName: input.fullName,
      phone,
      email: input.role === 'caregiver' ? (input.email ?? null) : null,
    };
    this.account = account;
    if (input.role === 'elder') {
      this.elderProfile = {
        id: account.id,
        fullName: input.fullName,
        phone,
        age: input.profile.ageYears ?? null,
        dateOfBirth: input.profile.dateOfBirth ?? null,
        bloodType: input.profile.bloodType ?? null,
        allergies: input.profile.allergies ?? null,
        chronicConditions: input.profile.chronicConditions ?? null,
        medicalNotes: input.profile.medicalNotes ?? null,
        emergencyContact: input.profile.emergencyContactName
          ? {
              name: input.profile.emergencyContactName,
              phone: input.profile.emergencyContactPhone ?? null,
            }
          : null,
      };
    }
    this.emit(TEST_TOKENS);
    return {
      account,
      elderProfile: input.role === 'elder' ? this.elderProfile : null,
      tokens: TEST_TOKENS,
    };
  }

  async logout(): Promise<void> {
    this.emit(null);
  }

  async me(): Promise<{
    account: Account;
    elderProfile: ElderlyProfile | null;
  }> {
    if (!this.tokens) {
      throw new ApiError('unauthenticated', 'Sign in required', 401);
    }
    return {
      account: this.account,
      elderProfile: this.account.role === 'elder' ? this.elderProfile : null,
    };
  }

  async listElders(): Promise<LinkedElder[]> {
    if (!this.tokens) {
      throw new ApiError('unauthenticated', 'Sign in required', 401);
    }
    return this.elders;
  }

  async redeemInvitation(
    input: RedeemInput,
  ): Promise<{ id: string; fullName: string }> {
    this.redeemInputs.push(input);
    if (this.redeemFailure) {
      throw this.redeemFailure;
    }
    const valid =
      'token' in input
        ? input.token === this.invitationToken
        : input.code.trim().toUpperCase() === this.invitationCode;
    if (!valid) {
      throw new ApiError('invitation_invalid', 'Invalid invitation', 404);
    }
    const elder = { id: 'elder-mahmoud', fullName: 'محمود علي' };
    this.elders = [
      ...this.elders.filter((item) => item.id !== elder.id),
      {
        id: elder.id,
        fullName: elder.fullName,
        age: 81,
        linkedAt: iso(),
        deviceStatus: 'not_registered',
        activeAlertCount: 0,
      },
    ];
    if (this.invitation) {
      this.invitation = {
        ...this.invitation,
        status: 'consumed',
        consumedAt: iso(),
        consumedBy: { id: this.account.id, fullName: this.account.fullName },
      };
    }
    return elder;
  }

  async getOverview(): Promise<Overview> {
    return {
      profile: this.elderProfile,
      device: this.device,
      latestReading: this.readings[this.readings.length - 1] ?? null,
      activeAlertCount: this.alerts.filter((alert) => alert.status === 'active')
        .length,
      caregivers: this.caregivers,
      serverTime: iso(),
    };
  }

  async listAlerts(): Promise<Alert[]> {
    return this.alerts;
  }

  async listReadings(): Promise<VitalReading[]> {
    return this.readings;
  }

  async acknowledgeAlert(alertId: string): Promise<Alert> {
    this.acknowledgedAlertIds.push(alertId);
    const alert = this.alerts.find((item) => item.id === alertId);
    if (!alert) {
      throw new ApiError('alert_not_found', 'Alert not found', 404);
    }
    const updated: Alert = {
      ...alert,
      status: 'acknowledged',
      acknowledgement: {
        acknowledgedAt: iso(),
        caregiverId: this.account.id,
        caregiverName: this.account.fullName,
      },
    };
    this.alerts = this.alerts.map((item) =>
      item.id === alertId ? updated : item,
    );
    return updated;
  }

  async listMyCaregivers(): Promise<Caregiver[]> {
    return this.caregivers;
  }

  async removeCaregiver(caregiverId: string): Promise<void> {
    this.removedCaregiverIds.push(caregiverId);
    if (!this.caregivers.some((item) => item.id === caregiverId)) {
      throw new ApiError('caregiver_not_found', 'Caregiver not found', 404);
    }
    this.caregivers = this.caregivers.filter((item) => item.id !== caregiverId);
  }

  async registerElderLocation(location: SosLocationInput): Promise<void> {
    void location;
  }

  async claimElderDevice(serial: string, apiKey: string): Promise<Device> {
    void apiKey;
    if (!this.device) {
      this.device = {
        id: 'EVV-DEMO-01',
        serial,
        displayName: 'EVIVor wearable',
        model: 'EVIVor Pico 2 W',
        firmwareVersion: null,
        batteryPercent: null,
        status: 'unknown',
        lastSyncAt: null,
      };
    }
    return this.device;
  }

  async sendSos(location?: SosLocationInput | null): Promise<SosResult> {
    this.sosCalls += 1;
    this.sosLocations.push(location ?? null);
    const alert: Alert = {
      id: 'alert-sos-new',
      elderId: this.elderProfile.id,
      deviceId: this.device?.id ?? null,
      type: 'SOS',
      source: 'app',
      status: 'active',
      createdAt: iso(),
      acknowledgement: null,
      location: location
        ? {
            latitude: location.latitude,
            longitude: location.longitude,
            accuracyM: location.accuracyM,
            capturedAt: location.capturedAt,
            source: location.source,
            isApproximate: location.source === 'last_known',
          }
        : null,
    };
    this.alerts = [alert, ...this.alerts];
    return { alert, notifiedCaregivers: this.caregivers.length };
  }

  async createInvitation(): Promise<CreatedInvitation> {
    const created = new Date();
    const expires = new Date(created.getTime() + 600_000);
    const invitation: Invitation = {
      id: 'inv-new',
      status: 'active',
      createdAt: created.toISOString(),
      expiresAt: expires.toISOString(),
      consumedAt: null,
      consumedBy: null,
    };
    this.invitation = invitation;
    return {
      invitation,
      qrPayload: this.invitationToken,
      manualCode: this.invitationCode,
      lifetimeSeconds: 600,
      serverTime: created.toISOString(),
    };
  }

  async getCurrentInvitation(): Promise<CurrentInvitation> {
    return { invitation: this.invitation, serverTime: iso() };
  }

  async cancelInvitation(): Promise<void> {
    this.cancelCalls += 1;
    if (this.invitation?.status === 'active') {
      this.invitation = { ...this.invitation, status: 'cancelled' };
    }
  }

  async registerPushToken(token: string): Promise<void> {
    this.pushTokens.push(token);
  }

  async unregisterPushToken(token: string): Promise<void> {
    this.pushTokens = this.pushTokens.filter((item) => item !== token);
  }

  async getBaseline(elderId?: string): Promise<BaselineStatus> {
    if (!this.tokens) {
      throw new ApiError('unauthenticated', 'Sign in required', 401);
    }
    void elderId;
    if (this.baselineFailure) {
      throw this.baselineFailure;
    }
    return this.baselineStatus;
  }

  async startBaselineSession(
    input: StartBaselineSessionInput,
  ): Promise<BaselineSession> {
    if (!this.tokens) {
      throw new ApiError('unauthenticated', 'Sign in required', 401);
    }
    // Mirrors the backend, which rejects a session without a consent version.
    if (!input.consentVersion) {
      throw new ApiError('consent_required', 'Consent required', 400);
    }
    if (this.baselineStatus.currentSession) {
      throw new ApiError('baseline_session_active', 'Session active', 409);
    }
    this.baselineSeq += 1;
    const now = iso();
    const session: BaselineSession = {
      id: `baseline-session-${this.baselineSeq}`,
      elderId: elderIdFor(input.elderId),
      activity: input.activity,
      status: 'active',
      targetSamples: input.targetSamples ?? 300,
      receivedSamples: 0,
      consentVersion: input.consentVersion,
      createdAt: now,
      startedAt: now,
      expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
      completedAt: null,
    };
    this.startedBaselineActivities.push(input.activity);
    this.baselineConsentVersions.push(input.consentVersion);
    this.baselineStatus = { ...this.baselineStatus, status: 'collecting', currentSession: session };
    return session;
  }

  async completeBaselineSession(
    sessionId: string,
    elderId?: string,
  ): Promise<CompletedBaseline> {
    if (!this.tokens) {
      throw new ApiError('unauthenticated', 'Sign in required', 401);
    }
    void elderId;
    const current = this.baselineStatus.currentSession;
    if (!current || current.id !== sessionId) {
      throw new ApiError('baseline_session_not_found', 'Session not found', 404);
    }
    // Never fabricate a completed profile: the session must have real device windows.
    if (current.receivedSamples < 1) {
      throw new ApiError(
        'baseline_samples_insufficient',
        'Not enough device samples',
        409,
      );
    }
    const completed: BaselineSession = {
      ...current,
      status: 'completed',
      completedAt: iso(),
    };
    const version =
      this.baselineStatus.profiles.reduce(
        (max, item) => Math.max(max, item.version),
        0,
      ) + 1;
    const profile: BaselineProfile = {
      id: `baseline-profile-${version}`,
      elderId: current.elderId,
      version,
      status: 'active',
      activity: current.activity,
      samplesUsed: current.receivedSamples,
      algorithmVersion: this.baselineStatus.algorithmVersion,
      computedAt: iso(),
      summary: { samples: current.receivedSamples, channels: {} },
    };
    // Recalibration keeps history: prior profiles for the same activity are superseded.
    const profiles = this.baselineStatus.profiles.map((item) =>
      item.status === 'active' && item.activity === current.activity
        ? { ...item, status: 'superseded' as const }
        : item,
    );
    this.baselineStatus = {
      ...this.baselineStatus,
      status: 'ready',
      currentSession: null,
      profiles: [...profiles, profile],
      activitiesCovered: [
        ...new Set([...this.baselineStatus.activitiesCovered, current.activity]),
      ],
    };
    return { session: completed, profile };
  }

  async cancelBaselineSession(
    sessionId: string,
    elderId?: string,
  ): Promise<BaselineSession> {
    if (!this.tokens) {
      throw new ApiError('unauthenticated', 'Sign in required', 401);
    }
    void elderId;
    const current = this.baselineStatus.currentSession;
    if (!current || current.id !== sessionId) {
      throw new ApiError('baseline_session_not_found', 'Session not found', 404);
    }
    const cancelled: BaselineSession = { ...current, status: 'cancelled' };
    this.baselineStatus = {
      ...this.baselineStatus,
      status: this.baselineStatus.profiles.length ? 'ready' : 'none',
      currentSession: null,
    };
    return cancelled;
  }
}

function elderIdFor(explicit?: string): string {
  return explicit ?? 'elder-fatima';
}

export function activeInvitation(expiresInMs = 600_000): Invitation {
  const created = new Date();
  return {
    id: 'inv-active',
    status: 'active',
    createdAt: created.toISOString(),
    expiresAt: new Date(created.getTime() + expiresInMs).toISOString(),
    consumedAt: null,
    consumedBy: null,
  };
}
