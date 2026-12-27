import type {
  Account,
  Alert,
  BaselineActivity,
  BaselineChannel,
  BaselineProfile,
  BaselineProfileStatus,
  BaselineSession,
  BaselineSessionStatus,
  BaselineStatus,
  BaselineStatusKind,
  BaselineSummary,
  Caregiver,
  CreatedInvitation,
  Device,
  ElderlyProfile,
  Invitation,
  LinkedElder,
  UserRole,
  VitalReading,
} from '@/types/models';

export interface WireAccount {
  id: string;
  role: UserRole;
  full_name: string;
  phone: string;
  email: string | null;
}

export interface WireElderProfile {
  id: string;
  full_name: string;
  phone: string | null;
  age_years: number | null;
  date_of_birth: string | null;
  blood_type: string | null;
  allergies: string | null;
  chronic_conditions: string | null;
  medical_notes: string | null;
  emergency_contact: { name: string | null; phone: string | null } | null;
}

export interface WireCaregiver {
  id: string;
  full_name: string;
  phone: string;
  linked_at: string;
}

export interface WireDevice {
  id: string;
  serial: string;
  display_name: string;
  model: string | null;
  firmware_version: string | null;
  battery_percent: number | null;
  status: 'online' | 'offline' | 'unknown';
  last_seen_at: string | null;
}

export interface WireReading {
  id: string;
  recorded_at: string;
  heart_rate_bpm: number | null;
  spo2_percent: number | null;
  body_temperature_c: number | null;
  source: string;
}

export interface WireAlertLocation {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  captured_at: string | null;
  source: 'gps' | 'last_known';
  is_approximate: boolean;
  location_status?: 'fresh' | 'stale' | 'unavailable';
  location_age_seconds?: number | null;
}

export interface WireAlert {
  id: string;
  elder_id: string;
  device_id: string | null;
  type: Alert['type'];
  source: string;
  status: Alert['status'];
  occurred_at: string;
  created_at: string;
  location?: WireAlertLocation | null;
  location_status?: 'fresh' | 'stale' | 'unavailable';
  location_age_seconds?: number | null;
  acknowledgement: {
    acknowledged_at: string;
    caregiver_id: string | null;
    caregiver_name: string | null;
  } | null;
}

export interface WireInvitation {
  id: string;
  status: Invitation['status'];
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
  consumed_by: { id: string; full_name: string } | null;
}

export interface WireLinkedElder {
  id: string;
  full_name: string;
  age_years: number | null;
  linked_at: string;
  device_status: WireDevice['status'] | 'not_registered';
  active_alert_count: number;
}

export function toAccount(wire: WireAccount): Account {
  return {
    id: wire.id,
    role: wire.role,
    fullName: wire.full_name,
    phone: wire.phone,
    email: wire.email,
  };
}

export function toElderProfile(wire: WireElderProfile): ElderlyProfile {
  return {
    id: wire.id,
    fullName: wire.full_name,
    phone: wire.phone,
    age: wire.age_years,
    dateOfBirth: wire.date_of_birth,
    bloodType: wire.blood_type,
    allergies: wire.allergies,
    chronicConditions: wire.chronic_conditions,
    medicalNotes: wire.medical_notes,
    emergencyContact: wire.emergency_contact,
  };
}

export function toCaregiver(wire: WireCaregiver): Caregiver {
  return {
    id: wire.id,
    fullName: wire.full_name,
    phone: wire.phone,
    linkedAt: wire.linked_at,
  };
}

function toConnection(status: WireDevice['status']): Device['status'] {
  if (status === 'online') {
    return 'connected';
  }
  return status === 'offline' ? 'disconnected' : 'unknown';
}

export function toDevice(wire: WireDevice | null): Device | null {
  if (!wire) {
    return null;
  }
  return {
    id: wire.id,
    serial: wire.serial,
    displayName: wire.display_name,
    model: wire.model,
    firmwareVersion: wire.firmware_version,
    batteryPercent: wire.battery_percent,
    status: toConnection(wire.status),
    lastSyncAt: wire.last_seen_at,
  };
}

export function toReading(wire: WireReading): VitalReading {
  return {
    id: wire.id,
    recordedAt: wire.recorded_at,
    heartRateBpm: wire.heart_rate_bpm,
    spo2Percent: wire.spo2_percent,
    bodyTemperatureC: wire.body_temperature_c,
    source: wire.source === 'demo' ? 'demo' : 'device',
  };
}

const ALERT_SOURCES: readonly Alert['source'][] = ['device', 'app', 'server', 'demo'];

export function toAlert(wire: WireAlert): Alert {
  return {
    id: wire.id,
    elderId: wire.elder_id,
    deviceId: wire.device_id,
    type: wire.type,
    source: ALERT_SOURCES.includes(wire.source as Alert['source'])
      ? (wire.source as Alert['source'])
      : 'device',
    status: wire.status,
    createdAt: wire.occurred_at,
    locationStatus: wire.location_status,
    locationAgeSeconds: wire.location_age_seconds,
    location: wire.location
      ? {
          latitude: wire.location.latitude,
          longitude: wire.location.longitude,
          accuracyM: wire.location.accuracy_m,
          capturedAt: wire.location.captured_at,
          source: wire.location.source,
          isApproximate: wire.location.is_approximate,
          status: wire.location.location_status,
          ageSeconds: wire.location.location_age_seconds,
        }
      : null,
    acknowledgement: wire.acknowledgement
      ? {
          acknowledgedAt: wire.acknowledgement.acknowledged_at,
          caregiverId: wire.acknowledgement.caregiver_id,
          caregiverName: wire.acknowledgement.caregiver_name,
        }
      : null,
  };
}

export function toInvitation(wire: WireInvitation): Invitation {
  return {
    id: wire.id,
    status: wire.status,
    createdAt: wire.created_at,
    expiresAt: wire.expires_at,
    consumedAt: wire.consumed_at,
    consumedBy: wire.consumed_by
      ? { id: wire.consumed_by.id, fullName: wire.consumed_by.full_name }
      : null,
  };
}

export function toLinkedElder(wire: WireLinkedElder): LinkedElder {
  return {
    id: wire.id,
    fullName: wire.full_name,
    age: wire.age_years,
    linkedAt: wire.linked_at,
    deviceStatus:
      wire.device_status === 'not_registered'
        ? 'not_registered'
        : toConnection(wire.device_status),
    activeAlertCount: wire.active_alert_count,
  };
}

export function toCreatedInvitation(wire: {
  invitation: WireInvitation;
  qr_payload: string;
  manual_code: string;
  lifetime_seconds: number;
  server_time: string;
}): CreatedInvitation {
  return {
    invitation: toInvitation(wire.invitation),
    qrPayload: wire.qr_payload,
    manualCode: wire.manual_code,
    lifetimeSeconds: wire.lifetime_seconds,
    serverTime: wire.server_time,
  };
}

// --- Personal baseline ---

export interface WireBaselineSession {
  id: string;
  elder_id: string;
  activity: string;
  status: string;
  target_samples: number;
  received_samples: number;
  consent_version: string;
  created_at: string;
  started_at: string;
  expires_at: string;
  completed_at: string | null;
}

export interface WireBaselineChannelStats {
  count: number;
  mean: number;
  std: number;
  min: number | null;
  max: number | null;
}

export interface WireBaselineSummary {
  samples: number;
  channels: Record<string, WireBaselineChannelStats>;
}

export interface WireBaselineProfile {
  id: string;
  elder_id: string;
  version: number;
  status: string;
  activity: string;
  samples_used: number;
  algorithm_version: string;
  computed_at: string;
  summary: WireBaselineSummary | null;
}

export interface WireBaselineStatus {
  status: string;
  current_session: WireBaselineSession | null;
  profiles: WireBaselineProfile[];
  activities_covered: string[];
  allowed_activities: string[];
  algorithm_version: string;
}

const BASELINE_ACTIVITIES: readonly BaselineActivity[] = [
  'standing',
  'sitting',
  'walking',
  'sit_stand',
  'daily',
];

const BASELINE_CHANNELS: readonly BaselineChannel[] = [
  'ax',
  'ay',
  'az',
  'gx',
  'gy',
  'gz',
];

// The server is the source of truth; unknown values are coerced defensively.
function toActivity(value: string): BaselineActivity {
  return (BASELINE_ACTIVITIES as readonly string[]).includes(value)
    ? (value as BaselineActivity)
    : 'daily';
}

function toSessionStatus(value: string): BaselineSessionStatus {
  return value === 'completed' || value === 'cancelled' || value === 'expired'
    ? value
    : 'active';
}

function toProfileStatus(value: string): BaselineProfileStatus {
  return value === 'superseded' ? 'superseded' : 'active';
}

function toStatusKind(value: string): BaselineStatusKind {
  return value === 'collecting' || value === 'ready' ? value : 'none';
}

function toSummary(wire: WireBaselineSummary | null): BaselineSummary {
  const channels: BaselineSummary['channels'] = {};
  for (const name of BASELINE_CHANNELS) {
    const stats = wire?.channels?.[name];
    if (stats) {
      channels[name] = { ...stats };
    }
  }
  return { samples: wire?.samples ?? 0, channels };
}

export function toBaselineSession(wire: WireBaselineSession): BaselineSession {
  return {
    id: wire.id,
    elderId: wire.elder_id,
    activity: toActivity(wire.activity),
    status: toSessionStatus(wire.status),
    targetSamples: wire.target_samples,
    receivedSamples: wire.received_samples,
    consentVersion: wire.consent_version,
    createdAt: wire.created_at,
    startedAt: wire.started_at,
    expiresAt: wire.expires_at,
    completedAt: wire.completed_at,
  };
}

export function toBaselineProfile(wire: WireBaselineProfile): BaselineProfile {
  return {
    id: wire.id,
    elderId: wire.elder_id,
    version: wire.version,
    status: toProfileStatus(wire.status),
    activity: toActivity(wire.activity),
    samplesUsed: wire.samples_used,
    algorithmVersion: wire.algorithm_version,
    computedAt: wire.computed_at,
    summary: toSummary(wire.summary),
  };
}

export function toBaselineStatus(wire: WireBaselineStatus): BaselineStatus {
  return {
    status: toStatusKind(wire.status),
    currentSession: wire.current_session
      ? toBaselineSession(wire.current_session)
      : null,
    profiles: wire.profiles.map(toBaselineProfile),
    activitiesCovered: wire.activities_covered.map(toActivity),
    allowedActivities: wire.allowed_activities.map(toActivity),
    algorithmVersion: wire.algorithm_version,
  };
}
