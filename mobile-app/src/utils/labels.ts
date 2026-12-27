import { I18nManager } from 'react-native';

import type { IoniconName } from '@/types/icons';
import type {
  Alert,
  AlertType,
  DeviceConnectionStatus,
} from '@/types/models';

export type Tone = 'success' | 'critical' | 'warning' | 'neutral' | 'info';

export interface AlertTypeMeta {
  label: string;
  icon: IoniconName;
  tone: Extract<Tone, 'critical' | 'warning' | 'neutral'>;
}

export const ALERT_META: Record<AlertType, AlertTypeMeta> = {
  FALL: { label: 'سقوط محتمل', icon: 'alert-circle', tone: 'critical' },
  SOS: { label: 'طلب مساعدة', icon: 'hand-left', tone: 'critical' },
  DEVICE_OFFLINE: {
    label: 'السوار مش متصل',
    icon: 'cloud-offline',
    tone: 'neutral',
  },
};

export function describeAlert(alert: Alert): string {
  switch (alert.type) {
    case 'FALL':
      return 'السوار رصد حركة شبه السقوط. اطمّن في أقرب وقت.';
    case 'SOS':
      return alert.source === 'app'
        ? 'اتطلبت مساعدة من التطبيق.'
        : 'اتداس زرار المساعدة في السوار.';
    case 'DEVICE_OFFLINE':
      return 'السوار بطّل يبعت إشارات. ممكن يكون مقفول أو بعيد عن الشبكة.';
  }
}

export const DEVICE_STATUS_LABEL: Record<
  DeviceConnectionStatus | 'not_registered',
  string
> = {
  connected: 'متصل',
  disconnected: 'مش متصل',
  unknown: 'لسه مستني أول إشارة',
  not_registered: 'مفيش سوار متسجل',
};

export function deviceTone(
  status: DeviceConnectionStatus | 'not_registered',
): Tone {
  if (status === 'connected') {
    return 'success';
  }
  if (status === 'disconnected') {
    return 'critical';
  }
  return 'neutral';
}

export function directionalIcon(
  direction: 'forward' | 'back',
  kind: 'arrow' | 'chevron' = 'arrow',
): IoniconName {
  const pointsLeft = (direction === 'forward') === I18nManager.isRTL;
  return `${kind}-${pointsLeft ? 'back' : 'forward'}` as IoniconName;
}
