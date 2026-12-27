import type {
  Alert,
  Caregiver,
  CareSnapshot,
  Device,
  ElderlyProfile,
  VitalReading,
} from '@/types/models';
import { getLatestReading } from '@/utils/careSelectors';

export const DEMO_ELDER_ID = 'elder-fatima';

const DEMO_HEART_RATE = [72, 74, 71, 69, 73, 76, 74, 78, 75, 73, 72, 74];
const DEMO_SPO2 = [97, 97, 96, 98, 97, 96, 97, 96, 97, 98, 97, 97];
const DEMO_TEMPERATURE = [
  36.5, 36.6, 36.4, 36.5, 36.6, 36.7, 36.6, 36.5, 36.6, 36.6, 36.5, 36.6,
];

const DEMO_CAREGIVERS: Caregiver[] = [
  {
    id: 'cg-amina',
    fullName: 'أمينة الحسن',
    relationship: 'بنتها',
    phone: '+201001422310',
  },
  {
    id: 'cg-khalid',
    fullName: 'خالد الحسن',
    relationship: 'ابنها',
    phone: '+201001488740',
  },
  {
    id: 'cg-layla',
    fullName: 'ليلى حداد',
    relationship: 'ممرضة منزلية',
    phone: '+201001455200',
  },
];

function minutesBefore(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}

function nameOf(id: string): string {
  return DEMO_CAREGIVERS.find((caregiver) => caregiver.id === id)?.fullName ?? '';
}

export function createDemoSnapshot(now: Date = new Date()): CareSnapshot {
  const caregivers = DEMO_CAREGIVERS.map((caregiver) => ({
    ...caregiver,
    linkedAt: minutesBefore(now, 60 * 24 * 30),
  }));

  const profile: ElderlyProfile = {
    id: DEMO_ELDER_ID,
    fullName: 'فاطمة الحسن',
    phone: '+201001400001',
    age: 78,
    dateOfBirth: '1948-03-14',
    bloodType: 'A+',
    allergies: 'البنسلين',
    chronicConditions: 'ضغط مرتفع وسكر',
    medicalNotes: 'بتاخد دوا الضغط الساعة 9 الصبح.',
    emergencyContact: { name: 'أمينة الحسن', phone: '+201001422310' },
  };

  const device: Device = {
    id: 'EVV-DEMO-01',
    serial: 'EVV-DEMO-01',
    displayName: 'سوار EVIVor',
    model: 'EVIVor Pico 2 W',
    firmwareVersion: '0.4.2-demo',
    batteryPercent: 84,
    status: 'connected',
    lastSyncAt: minutesBefore(now, 3),
  };

  const readings: VitalReading[] = DEMO_HEART_RATE.map((heartRate, index) => ({
    id: `reading-${String(index + 1).padStart(2, '0')}`,
    recordedAt: minutesBefore(
      now,
      6 + (DEMO_HEART_RATE.length - 1 - index) * 60,
    ),
    heartRateBpm: heartRate,
    spo2Percent: DEMO_SPO2[index],
    bodyTemperatureC: DEMO_TEMPERATURE[index],
    source: 'demo',
  }));

  const alerts: Alert[] = [
    {
      id: 'alert-fall-01',
      elderId: DEMO_ELDER_ID,
      deviceId: device.id,
      type: 'FALL',
      source: 'demo',
      status: 'active',
      createdAt: minutesBefore(now, 38),
      acknowledgement: null,
    },
    {
      id: 'alert-sos-01',
      elderId: DEMO_ELDER_ID,
      deviceId: device.id,
      type: 'SOS',
      source: 'demo',
      status: 'acknowledged',
      createdAt: minutesBefore(now, 302),
      acknowledgement: {
        acknowledgedAt: minutesBefore(now, 295),
        caregiverId: 'cg-amina',
        caregiverName: nameOf('cg-amina'),
      },
    },
    {
      id: 'alert-offline-01',
      elderId: DEMO_ELDER_ID,
      deviceId: device.id,
      type: 'DEVICE_OFFLINE',
      source: 'demo',
      status: 'acknowledged',
      createdAt: minutesBefore(now, 1_560),
      acknowledgement: {
        acknowledgedAt: minutesBefore(now, 1_538),
        caregiverId: 'cg-khalid',
        caregiverName: nameOf('cg-khalid'),
      },
    },
  ];

  return {
    profile,
    device,
    readings,
    latestReading: getLatestReading(readings),
    alerts,
    caregivers,
    generatedAt: now.toISOString(),
    isDemo: true,
  };
}
