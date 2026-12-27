import type { IoniconName } from '@/types/icons';
import type { VitalReading } from '@/types/models';

export type VitalMetric = 'heartRate' | 'spo2' | 'temperature';

export function isMeasuredVital(
  value: number | null | undefined,
): value is number {
  // Zero/negative readings are placeholders, never real physiologic measurements.
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isMeasuredTemperature(
  value: number | null | undefined,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= -55 &&
    value <= 125
  );
}

export interface VitalMetricConfig {
  key: VitalMetric;
  label: string;
  shortLabel: string;
  unit: string;
  spokenUnit: string;
  icon: IoniconName;
  getValue: (reading: VitalReading) => number | null;
  formatValue: (value: number) => string;
}

export const VITAL_METRICS: VitalMetricConfig[] = [
  {
    key: 'heartRate',
    label: 'نبض القلب',
    shortLabel: 'النبض',
    unit: 'نبضة/د',
    spokenUnit: 'نبضة في الدقيقة',
    icon: 'heart',
    getValue: (reading) =>
      isMeasuredVital(reading.heartRateBpm) ? reading.heartRateBpm : null,
    formatValue: (value) => String(Math.round(value)),
  },
  {
    key: 'spo2',
    label: 'نسبة الأكسجين',
    shortLabel: 'الأكسجين',
    unit: '%',
    spokenUnit: 'في المية',
    icon: 'water',
    getValue: (reading) =>
      isMeasuredVital(reading.spo2Percent) ? reading.spo2Percent : null,
    formatValue: (value) => String(Math.round(value)),
  },
  {
    key: 'temperature',
    label: 'حرارة المستشعر الخام',
    shortLabel: 'الحرارة',
    unit: '°م',
    spokenUnit: 'درجة مئوية',
    icon: 'thermometer',
    getValue: (reading) =>
      isMeasuredTemperature(reading.bodyTemperatureC)
        ? reading.bodyTemperatureC
        : null,
    formatValue: (value) => value.toFixed(2),
  },
];

export function getVitalMetric(key: VitalMetric): VitalMetricConfig {
  const metric = VITAL_METRICS.find((item) => item.key === key);
  if (!metric) {
    throw new Error(`Unknown vital metric: ${key}`);
  }
  return metric;
}
