import type { IoniconName } from '@/types/icons';
import type {
  BaselineActivity,
  BaselineDisplayState,
  BaselineProfile,
  BaselineSession,
  BaselineStatus,
} from '@/types/models';
import type { Tone } from '@/utils/labels';

// The version of the consent copy the elder agreed to. It is recorded on every
// calibration session so a profile can always be traced back to a consent text.
export const BASELINE_CONSENT_VERSION = 'baseline-consent-v1';

export interface BaselineActivityMeta {
  key: BaselineActivity;
  label: string;
  short: string;
  description: string;
  instruction: string;
  icon: IoniconName;
}

export const BASELINE_ACTIVITY_ORDER: BaselineActivity[] = [
  'standing',
  'sitting',
  'walking',
  'sit_stand',
  'daily',
];

export const BASELINE_ACTIVITY_META: Record<BaselineActivity, BaselineActivityMeta> = {
  standing: {
    key: 'standing',
    label: 'الوقوف',
    short: 'وقوف',
    description: 'قف ثابت شوية',
    instruction: 'قف ثابت، ولو محتاج اتكّي على حاجة سندك. خليك كده لحد ما نقولك خلص.',
    icon: 'body-outline',
  },
  sitting: {
    key: 'sitting',
    label: 'القعود',
    short: 'قعود',
    description: 'اقعد مرتاح',
    instruction: 'اقعد على كرسي ثابت وسند ضهرك، واسترخي شوية.',
    icon: 'accessibility-outline',
  },
  walking: {
    key: 'walking',
    label: 'المشي',
    short: 'مشي',
    description: 'امشي خطوات بسيطة',
    instruction: 'امشي خطوات بسيطة في مكان آمن وجنبك حد لو محتاج.',
    icon: 'walk-outline',
  },
  sit_stand: {
    key: 'sit_stand',
    label: 'القيام من على الكرسي',
    short: 'قيام',
    description: 'قوم واقعد بهدوء',
    instruction: 'قوم من على الكرسي واقعد تاني بهدوء، من غير ما تستعجل.',
    icon: 'fitness-outline',
  },
  daily: {
    key: 'daily',
    label: 'الحركة اليومية',
    short: 'يومي',
    description: 'حركتك في يومك',
    instruction: 'خليك بتعمل أنشطتك العادية زي أي يوم، وإحنا نجمع حركتك.',
    icon: 'repeat-outline',
  },
};

export function activityLabel(activity: BaselineActivity): string {
  return BASELINE_ACTIVITY_META[activity].label;
}

export interface BaselineStateMeta {
  label: string;
  tone: Tone;
  detail: string;
}

export const BASELINE_STATE_META: Record<BaselineDisplayState, BaselineStateMeta> = {
  not_started: {
    label: 'لسه ما بدأش',
    tone: 'neutral',
    detail: 'لسه مفيش مرجع لحركة الشخص ده.',
  },
  awaiting_device: {
    label: 'مستني بيانات السوار',
    tone: 'warning',
    detail: 'الجلسة مفتوحة بس لسه مفيش نوافذ حقيقية وصلت من السوار.',
  },
  collecting: {
    label: 'بيتجمّع دلوقتي',
    tone: 'info',
    detail: 'بيوصل نوافذ من السوار وبيتجمّعوا.',
  },
  completed: {
    label: 'المرجع جاهز',
    tone: 'success',
    detail: 'في مرجع شخصي متسجل لحركة الشخص ده.',
  },
  cancelled: {
    label: 'اتلغت',
    tone: 'neutral',
    detail: 'آخر جلسة معايرة اتلغت قبل ما تكمّل.',
  },
  expired: {
    label: 'خلصت مدتها',
    tone: 'warning',
    detail: 'آخر جلسة معايرة خلصت مدتها قبل ما تكمّل.',
  },
};

// The backend only returns an active session, so cancelled/expired are transient
// states the UI shows right after the matching action.
export function baselineDisplayState(
  status: BaselineStatus,
): BaselineDisplayState {
  const session = status.currentSession;
  if (session) {
    if (session.status === 'active') {
      return session.receivedSamples > 0 ? 'collecting' : 'awaiting_device';
    }
    if (session.status === 'cancelled') {
      return 'cancelled';
    }
    if (session.status === 'expired') {
      return 'expired';
    }
  }
  if (status.profiles.length > 0) {
    return 'completed';
  }
  return 'not_started';
}

export function latestProfile(status: BaselineStatus): BaselineProfile | null {
  if (status.profiles.length === 0) {
    return null;
  }
  return status.profiles.reduce((latest, item) =>
    item.version > latest.version ? item : latest,
  );
}

export function lastCalibratedAt(status: BaselineStatus): string | null {
  return latestProfile(status)?.computedAt ?? null;
}

// Accepted windows: whatever the backend has genuinely folded into aggregates.
export function acceptedWindows(status: BaselineStatus): number {
  const session: BaselineSession | null = status.currentSession;
  if (session) {
    return session.receivedSamples;
  }
  return status.profiles.reduce((sum, item) => sum + item.samplesUsed, 0);
}

// A session can only be finalized once the backend has received enough genuine
// device windows. The app never marks collection complete on its own.
export function hasEnoughWindows(session: BaselineSession): boolean {
  return session.receivedSamples >= session.targetSamples;
}
