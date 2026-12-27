export type UserRole = 'caregiver' | 'elder';

export type DeviceConnectionStatus = 'connected' | 'disconnected' | 'unknown';

export type AlertType = 'FALL' | 'SOS' | 'DEVICE_OFFLINE';

export type AlertStatus = 'active' | 'acknowledged';

export type AlertSource = 'device' | 'app' | 'server' | 'demo';

export type ReadingSource = 'device' | 'demo';

export interface Account {
  id: string;
  role: UserRole;
  fullName: string;
  phone: string;
  email: string | null;
}

export interface EmergencyContact {
  name: string | null;
  phone: string | null;
}

export interface Caregiver {
  id: string;
  fullName: string;
  phone: string;
  linkedAt?: string;
  relationship?: string;
}

export interface ElderlyProfile {
  id: string;
  fullName: string;
  phone: string | null;
  age: number | null;
  dateOfBirth: string | null;
  bloodType: string | null;
  allergies: string | null;
  chronicConditions: string | null;
  medicalNotes: string | null;
  emergencyContact: EmergencyContact | null;
}

export interface Device {
  id: string;
  serial: string;
  displayName: string;
  model: string | null;
  firmwareVersion: string | null;
  batteryPercent: number | null;
  status: DeviceConnectionStatus;
  lastSyncAt: string | null;
}

export interface VitalReading {
  id: string;
  recordedAt: string;
  heartRateBpm: number | null;
  spo2Percent: number | null;
  bodyTemperatureC: number | null;
  source: ReadingSource;
}

export interface Acknowledgement {
  acknowledgedAt: string;
  caregiverId: string | null;
  caregiverName: string | null;
}

export interface AlertLocation {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  capturedAt: string | null;
  source: 'gps' | 'last_known';
  isApproximate: boolean;
  status?: 'fresh' | 'stale' | 'unavailable';
  ageSeconds?: number | null;
}

export interface Alert {
  id: string;
  elderId: string;
  deviceId: string | null;
  type: AlertType;
  source: AlertSource;
  status: AlertStatus;
  createdAt: string;
  acknowledgement: Acknowledgement | null;
  location?: AlertLocation | null;
  locationStatus?: 'fresh' | 'stale' | 'unavailable';
  locationAgeSeconds?: number | null;
}

export interface CareSnapshot {
  profile: ElderlyProfile;
  device: Device | null;
  readings: VitalReading[];
  latestReading: VitalReading | null;
  alerts: Alert[];
  caregivers: Caregiver[];
  generatedAt: string;
  isDemo: boolean;
}

export interface LinkedElder {
  id: string;
  fullName: string;
  age: number | null;
  linkedAt: string;
  deviceStatus: DeviceConnectionStatus | 'not_registered';
  activeAlertCount: number;
}

export type InvitationStatus = 'active' | 'consumed' | 'cancelled' | 'expired';

export interface Invitation {
  id: string;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
  consumedBy: { id: string; fullName: string } | null;
}

export interface CreatedInvitation {
  invitation: Invitation;
  qrPayload: string;
  manualCode: string;
  lifetimeSeconds: number;
  serverTime: string;
}

// --- Personal baseline (advisory movement reference; separate from fall detection) ---

export type BaselineActivity =
  | 'standing'
  | 'sitting'
  | 'walking'
  | 'sit_stand'
  | 'daily';

export type BaselineSessionStatus =
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type BaselineProfileStatus = 'active' | 'superseded';

export type BaselineChannel = 'ax' | 'ay' | 'az' | 'gx' | 'gy' | 'gz';

// The status the backend reports for an elder's baseline as a whole.
export type BaselineStatusKind = 'none' | 'collecting' | 'ready';

// A presentation-level state derived from the raw status; drives the UI copy.
export type BaselineDisplayState =
  | 'not_started'
  | 'awaiting_device'
  | 'collecting'
  | 'completed'
  | 'cancelled'
  | 'expired';

export interface BaselineChannelStats {
  count: number;
  mean: number;
  std: number;
  min: number | null;
  max: number | null;
}

// Aggregate-only: the backend never stores or returns raw MPU6050 samples.
export interface BaselineSummary {
  samples: number;
  channels: Partial<Record<BaselineChannel, BaselineChannelStats>>;
}

export interface BaselineSession {
  id: string;
  elderId: string;
  activity: BaselineActivity;
  status: BaselineSessionStatus;
  targetSamples: number;
  receivedSamples: number;
  consentVersion: string;
  createdAt: string;
  startedAt: string;
  expiresAt: string;
  completedAt: string | null;
}

export interface BaselineProfile {
  id: string;
  elderId: string;
  version: number;
  status: BaselineProfileStatus;
  activity: BaselineActivity;
  samplesUsed: number;
  algorithmVersion: string;
  computedAt: string;
  summary: BaselineSummary;
}

export interface BaselineStatus {
  status: BaselineStatusKind;
  currentSession: BaselineSession | null;
  profiles: BaselineProfile[];
  activitiesCovered: BaselineActivity[];
  allowedActivities: BaselineActivity[];
  algorithmVersion: string;
}
