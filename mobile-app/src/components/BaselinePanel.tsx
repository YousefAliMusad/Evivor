import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { InfoRow } from '@/components/InfoRow';
import { SectionHeader } from '@/components/SectionHeader';
import { InlineError, InlineSuccess } from '@/components/StateView';
import { StatusPill } from '@/components/StatusPill';
import { useBaseline } from '@/state/useBaseline';
import { colors, radius, spacing } from '@/theme';
import type { BaselineStatus } from '@/types/models';
import {
  BASELINE_STATE_META,
  acceptedWindows,
  activityLabel,
  baselineDisplayState,
  lastCalibratedAt,
  latestProfile,
} from '@/utils/baseline';
import { formatAlertTimestamp, ltr } from '@/utils/format';

interface BaselinePanelProps {
  elderId?: string;
  elderName: string;
}

export function BaselinePanel({ elderId, elderName }: BaselinePanelProps) {
  const baseline = useBaseline(elderId);

  return (
    <>
      <SectionHeader
        caption="مرجع لحركة الشخص، منفصل تمامًا عن رصد السقوط."
        title="المعايرة الشخصية"
      />
      <Card>
        {baseline.status === 'loading' ? (
          <AppText tone="muted" variant="body">
            بنجيب حالة المعايرة...
          </AppText>
        ) : baseline.status === 'error' || !baseline.baseline ? (
          <View style={styles.stack}>
            <InlineError
              message={baseline.errorMessage ?? 'مش قادرين نجيب حالة المعايرة.'}
            />
            <Button
              label="جرّب تاني"
              onPress={baseline.reload}
              testID="baseline-retry"
              variant="secondary"
            />
          </View>
        ) : (
          <PanelBody
            baseline={baseline}
            data={baseline.baseline}
            elderName={elderName}
          />
        )}
      </Card>
    </>
  );
}

function PanelBody({
  baseline,
  data,
  elderName,
}: {
  baseline: ReturnType<typeof useBaseline>;
  data: BaselineStatus;
  elderName: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [consented, setConsented] = useState(false);

  const state = baselineDisplayState(data);
  const meta = BASELINE_STATE_META[state];
  const session = data.currentSession;
  const profile = latestProfile(data);
  const windows = acceptedWindows(data);
  const lastAt = lastCalibratedAt(data);
  const recalibrationActivity = profile?.activity ?? 'daily';

  return (
    <View style={styles.stack}>
      <View style={styles.statusRow}>
        <StatusPill label={meta.label} tone={meta.tone} />
        <AppText tone="muted" variant="caption">
          {ltr(`EDA ${data.algorithmVersion}`)}
        </AppText>
      </View>

      <InfoRow
        first
        label="آخر معايرة"
        value={lastAt ? formatAlertTimestamp(lastAt) : 'لسه مفيش'}
      />
      <InfoRow
        label="الأنشطة اللي اتغطت"
        value={
          data.activitiesCovered.length > 0
            ? data.activitiesCovered.map(activityLabel).join('، ')
            : 'مفيش'
        }
      />
      <InfoRow label="النوافذ المقبولة" value={ltr(`${windows}`)} />
      <InfoRow
        label="إصدار المرجع"
        value={profile ? ltr(`v${profile.version}`) : '—'}
      />

      {session ? (
        <View style={styles.progress}>
          <AppText variant="label">
            جلسة شغالة: {activityLabel(session.activity)}
          </AppText>
          <AppText tone="muted" variant="caption">
            {ltr(`${session.receivedSamples}`)} من {ltr(`${session.targetSamples}`)}{' '}
            نافذة اتقبلت من السوار.
          </AppText>
        </View>
      ) : null}

      {state === 'awaiting_device' || state === 'collecting' ? (
        <DeviceWaitingNotice />
      ) : null}

      {baseline.actionError ? (
        <InlineError message={baseline.actionError} />
      ) : null}

      {baseline.outcome === 'cancelled' ? (
        <InlineSuccess message="اتلغت جلسة المعايرة، ومفيش أي مرجع اتغيّر." />
      ) : null}
      {baseline.outcome === 'expired' ? (
        <InlineError message="جلسة المعايرة خلصت مدتها من غير ما تكتمل." />
      ) : null}

      {session ? (
        <Button
          label="إلغاء المعايرة"
          onPress={() => {
            void baseline.cancelSession();
          }}
          loading={baseline.busy}
          testID="baseline-cancel"
          variant="secondary"
        />
      ) : confirming ? (
        <View style={styles.confirm}>
          <AppText variant="bodyStrong">
            {state === 'not_started'
              ? `نبدأ معايرة جديدة لـ ${elderName}؟`
              : `نعمل معايرة جديدة لـ ${elderName}؟`}
          </AppText>
          <AppText tone="muted" variant="caption">
            ده هيفتح جلسة جديدة على {activityLabel(recalibrationActivity)}، وكل
            معايرة بتتعمل كإصدار جديد من غير ما نمسح الإصدارات القديمة. المعايرة
            محتاجة نوافذ حركة حقيقية من السوار.
          </AppText>
          <ConsentToggle checked={consented} onChange={setConsented} />
          <Button
            disabled={!consented || baseline.busy}
            label="تأكيد بدء المعايرة"
            onPress={() => {
              setConfirming(false);
              void baseline.startSession(recalibrationActivity);
            }}
            loading={baseline.busy}
            testID="baseline-confirm-start"
          />
          <Button
            disabled={baseline.busy}
            label="رجوع"
            onPress={() => {
              setConfirming(false);
              setConsented(false);
            }}
            variant="ghost"
          />
        </View>
      ) : (
        <Button
          icon="refresh-outline"
          label={
            state === 'not_started' ? 'ابدأ معايرة جديدة' : 'معايرة جديدة (إصدار جديد)'
          }
          onPress={() => {
            setConsented(false);
            setConfirming(true);
          }}
          testID="baseline-recalibrate"
          variant="secondary"
        />
      )}
    </View>
  );
}

export function ConsentToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      testID="baseline-consent"
      style={({ pressed }) => [
        styles.consent,
        checked && styles.consentChecked,
        pressed && styles.consentPressed,
      ]}
    >
      <Ionicons
        color={checked ? colors.success : colors.subtle}
        name={checked ? 'checkbox' : 'square-outline'}
        size={24}
      />
      <AppText style={styles.consentText} variant="body">
        أوافق على جمع قياسات حركة من السوار لعمل مرجع شخصي.
      </AppText>
    </Pressable>
  );
}

export function DeviceWaitingNotice() {
  return (
    <View style={styles.notice} testID="baseline-device-waiting">
      <Ionicons color={colors.warning} name="bluetooth-outline" size={20} />
      <View style={styles.noticeText}>
        <AppText tone="warning" variant="label">
          بنستنى بيانات السوار
        </AppText>
        <AppText tone="muted" variant="caption">
          جمع الحركة الحقيقي محتاج السوار يبعت قياسات MPU6050 للخدمة. الربط
          اللاسلكي لسه تحت التطوير، وبالتالي مش هنكمل أي معايرة من غير نوافذ
          حقيقية توصل من السوار.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  progress: {
    gap: 2,
    backgroundColor: colors.mintFaint,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderColor: '#F0E2C4',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noticeText: {
    flex: 1,
    gap: 1,
  },
  confirm: {
    gap: spacing.sm,
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
  },
  consent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.ivoryDeep,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  consentChecked: {
    backgroundColor: colors.successSoft,
    borderColor: '#CBE7DB',
  },
  consentPressed: {
    opacity: 0.9,
  },
  consentText: {
    flex: 1,
  },
});
