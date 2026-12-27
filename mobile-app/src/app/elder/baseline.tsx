import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { ChoiceCard } from '@/components/ChoiceCard';
import { ConsentToggle, DeviceWaitingNotice } from '@/components/BaselinePanel';
import { Screen } from '@/components/Screen';
import { InlineError } from '@/components/StateView';
import { StatusPill } from '@/components/StatusPill';
import { useBaseline } from '@/state/useBaseline';
import { colors, radius, spacing } from '@/theme';
import type { BaselineActivity, BaselineStatus } from '@/types/models';
import {
  BASELINE_ACTIVITY_META,
  BASELINE_ACTIVITY_ORDER,
  BASELINE_STATE_META,
  activityLabel,
  baselineDisplayState,
  lastCalibratedAt,
} from '@/utils/baseline';
import { formatAlertTimestamp, ltr } from '@/utils/format';

export default function ElderBaselineScreen() {
  const baseline = useBaseline();

  return (
    <Screen>
      <BackLink label="رجوع" onPress={() => router.back()} />

      <View style={styles.head}>
        <AppText variant="elderTitle">معايرة الحركة</AppText>
        <AppText tone="muted" variant="elderBody">
          بنعمل مرجع لحركتك الطبيعية، عشان نعرف أي تغيير بعدين. ده مش إنذار
          سقوط، والسقوط بيتحسب على السوار زي ما هو.
        </AppText>
      </View>

      {baseline.status === 'loading' ? (
        <AppText tone="muted" variant="elderBody">
          بنجيب حالة معايرتك...
        </AppText>
      ) : baseline.status === 'error' || !baseline.baseline ? (
        <View style={styles.stack}>
          <InlineError
            message={baseline.errorMessage ?? 'مش قادرين نجيب حالة المعايرة.'}
          />
          <Button
            label="جرّب تاني"
            onPress={baseline.reload}
            size="large"
            testID="baseline-retry"
          />
        </View>
      ) : (
        <BaselineBody baseline={baseline} data={baseline.baseline} />
      )}
    </Screen>
  );
}

function BaselineBody({
  baseline,
  data,
}: {
  baseline: ReturnType<typeof useBaseline>;
  data: BaselineStatus;
}) {
  const state = baselineDisplayState(data);
  const meta = BASELINE_STATE_META[state];
  const [consented, setConsented] = useState(false);
  const [activity, setActivity] = useState<BaselineActivity | null>(null);
  const [showConsent, setShowConsent] = useState(state === 'not_started');
  const [consentError, setConsentError] = useState(false);
  const session = data.currentSession;

  if (session) {
    return (
      <View style={styles.stack}>
        <View style={styles.statusRow}>
          <StatusPill label={meta.label} tone={meta.tone} />
          <AppText variant="label">جلسة {activityLabel(session.activity)}</AppText>
        </View>
        <View style={styles.card}>
          <AppText variant="elderBody">
            اتقبل {ltr(`${session.receivedSamples}`)} من {ltr(`${session.targetSamples}`)}{' '}
            نافذة من السوار.
          </AppText>
        </View>
        <DeviceWaitingNotice />
        {baseline.actionError ? <InlineError message={baseline.actionError} /> : null}
        <Button
          label="إلغاء المعايرة"
          loading={baseline.busy}
          onPress={() => {
            void baseline.cancelSession();
          }}
          size="large"
          testID="baseline-cancel"
          variant="secondary"
        />
      </View>
    );
  }

  const lastAt = lastCalibratedAt(data);

  return (
    <View style={styles.stack}>
      {state === 'completed' || data.profiles.length > 0 ? (
        <View style={styles.doneCard}>
          <Ionicons color={colors.success} name="checkmark-circle" size={44} />
          <AppText variant="elderTitle">معايرتك جاهزة</AppText>
          <AppText tone="muted" variant="elderBody">
            {lastAt
              ? `آخر معايرة: ${formatAlertTimestamp(lastAt)}`
              : 'في مرجع متسجل لحركتك.'}
          </AppText>
          <View style={styles.versions}>
            {data.profiles.map((profile) => (
              <View key={profile.id} style={styles.versionRow}>
                <AppText variant="label">{ltr(`v${profile.version}`)}</AppText>
                <AppText style={styles.versionText} tone="muted" variant="caption">
                  {activityLabel(profile.activity)} ·{' '}
                  {formatAlertTimestamp(profile.computedAt)}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {baseline.outcome === 'cancelled' ? (
        <InlineError message="اتلغت المعايرة، ومفيش حاجة اتغيرت." />
      ) : null}
      {baseline.outcome === 'expired' ? (
        <InlineError message="جلسة المعايرة خلصت مدتها من غير ما تكتمل." />
      ) : null}

      {showConsent ? (
        <ConsentForm
          activity={activity}
          baseline={baseline}
          consentError={consentError}
          consented={consented}
          onConsent={(next) => {
            setConsented(next);
            if (next) {
              setConsentError(false);
            }
          }}
          onSelect={setActivity}
          onStart={() => {
            if (!consented) {
              setConsentError(true);
              return;
            }
            if (activity) {
              void baseline.startSession(activity);
            }
          }}
        />
      ) : (
        <Button
          icon="refresh-outline"
          label={data.profiles.length > 0 ? 'معايرة جديدة' : 'ابدأ المعايرة'}
          onPress={() => setShowConsent(true)}
          size="large"
          testID="baseline-show-consent"
        />
      )}
    </View>
  );
}

function ConsentForm({
  activity,
  baseline,
  consented,
  consentError,
  onConsent,
  onSelect,
  onStart,
}: {
  activity: BaselineActivity | null;
  baseline: ReturnType<typeof useBaseline>;
  consented: boolean;
  consentError: boolean;
  onConsent: (next: boolean) => void;
  onSelect: (next: BaselineActivity) => void;
  onStart: () => void;
}) {
  const canStart = consented && activity !== null && !baseline.busy;

  return (
    <View style={styles.stack}>
      <View style={styles.card}>
        <AppText variant="elderBody">
          هنطلب منك تعمل حركة بسيطة والسوار بيقرا. اختار الحركة اللي تحب نبدأ
          بيها.
        </AppText>
      </View>

      <ConsentToggle checked={consented} onChange={onConsent} />
      {consentError ? (
        <InlineError message="لازم توافق الأول قبل ما نبدأ." />
      ) : null}

      <AppText variant="label">اختار الحركة</AppText>
      <View style={styles.choices}>
        {BASELINE_ACTIVITY_ORDER.map((key) => {
          const meta = BASELINE_ACTIVITY_META[key];
          return (
            <ChoiceCard
              description={meta.description}
              icon={meta.icon}
              key={key}
              onPress={() => onSelect(key)}
              selected={activity === key}
              testID={`baseline-activity-${key}`}
              title={meta.label}
            />
          );
        })}
      </View>

      {activity ? (
        <View style={styles.instruction}>
          <Ionicons color={colors.teal} name="information-circle-outline" size={20} />
          <AppText style={styles.instructionText} variant="body">
            {BASELINE_ACTIVITY_META[activity].instruction}
          </AppText>
        </View>
      ) : null}

      {baseline.actionError ? <InlineError message={baseline.actionError} /> : null}

      <Button
        disabled={!canStart}
        icon="play"
        label="ابدأ المعايرة"
        loading={baseline.busy}
        loadingLabel="بنبدأ..."
        onPress={onStart}
        size="large"
        testID="baseline-start"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  stack: {
    gap: spacing.md,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  doneCard: {
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.successSoft,
    borderRadius: radius.xl,
    padding: spacing.lg + 2,
  },
  versions: {
    alignSelf: 'stretch',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  versionText: {
    flex: 1,
  },
  choices: {
    gap: spacing.sm,
  },
  instruction: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.mintFaint,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  instructionText: {
    flex: 1,
  },
});
