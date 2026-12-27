import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AlertCard } from '@/components/AlertCard';
import { AppHeader } from '@/components/AppHeader';
import { AppText } from '@/components/AppText';
import { DemoNotice } from '@/components/DemoNotice';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { StatusPill } from '@/components/StatusPill';
import { InlineError } from '@/components/StateView';
import { useCareData } from '@/state/CareProvider';
import { colors, radius, spacing } from '@/theme';
import {
  getAcknowledgedAlerts,
  sortAlertsNewestFirst,
} from '@/utils/careSelectors';
import { alertsCount } from '@/utils/format';

export default function AlertsScreen() {
  const { alertId } = useLocalSearchParams<{ alertId?: string }>();
  const {
    snapshot,
    activeAlerts,
    acknowledgingAlertId,
    acknowledgeError,
    acknowledgeAlert,
    refresh,
  } = useCareData();

  const alerts = sortAlertsNewestFirst(snapshot.alerts);
  const acknowledgedCount = getAcknowledgedAlerts(snapshot.alerts).length;

  return (
    <Screen>
      <AppHeader
        demo={snapshot.isDemo}
        subtitle={`كل التنبيهات اللي وصلت عن ${snapshot.profile.fullName}`}
        title="التنبيهات"
      />

      {snapshot.isDemo ? (
        <DemoNotice text="التنبيهات اللي على الشاشة دي بيانات تجريبية. مفيش سقوط حقيقي ولا انقطاع حصل." />
      ) : null}

      <View style={styles.stats}>
        <View style={styles.statCell}>
          <View
            style={[
              styles.statDot,
              {
                backgroundColor:
                  activeAlerts.length > 0 ? colors.critical : colors.success,
              },
            ]}
          />
          <View style={styles.statText}>
            <AppText variant="metric">{String(activeAlerts.length)}</AppText>
            <AppText tone="muted" variant="caption">
              محتاج متابعة
            </AppText>
          </View>
        </View>
        <View style={[styles.statCell, styles.statDivider]}>
          <View style={[styles.statDot, { backgroundColor: colors.success }]} />
          <View style={styles.statText}>
            <AppText variant="metric">{String(acknowledgedCount)}</AppText>
            <AppText tone="muted" variant="caption">
              تم الاطلاع
            </AppText>
          </View>
        </View>
        <View style={styles.statCell}>
          <StatusPill
            label={alerts.length > 0 ? alertsCount(alerts.length) : 'مفيش تنبيهات'}
            tone={activeAlerts.length > 0 ? 'critical' : 'success'}
          />
        </View>
      </View>

      {acknowledgeError ? <InlineError message={acknowledgeError} /> : null}

      <SectionHeader
        right={
          <AppText tone="subtle" variant="caption">
            الأحدث الأول
          </AppText>
        }
        title="سجل التنبيهات"
      />

      <View style={styles.list}>
        {alerts.length === 0 ? (
          <View style={styles.empty}>
            <AppText tone="muted" variant="body">
              مفيش تنبيهات متسجلة لحد دلوقتي.
            </AppText>
          </View>
        ) : (
          alerts.map((alert, index) => (
            <AlertCard
              acknowledgedByName={alert.acknowledgement?.caregiverName}
              alert={alert}
              highlighted={alertId === alert.id}
              isAcknowledging={acknowledgingAlertId === alert.id}
              key={alert.id}
              last={index === alerts.length - 1}
              onAcknowledge={(id) => {
                void acknowledgeAlert(id);
              }}
            />
          ))
        )}
      </View>

      <View style={styles.footerRow}>
        <AppText style={styles.footnote} tone="subtle" variant="caption">
          رصد السقوط بيحصل على السوار نفسه. التطبيق بيعرض التنبيه ويسجل
          الاطلاع، وتأكيد الاطلاع مش معناه إن الحالة اتحلت.
        </AppText>
      </View>

      <View style={styles.refresh}>
        <AppText
          accessibilityRole="button"
          onPress={() => {
            void refresh();
          }}
          tone="teal"
          variant="label"
        >
          تحديث التنبيهات
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md + 2,
  },
  statCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  statDivider: {
    flex: 1,
    paddingStart: spacing.md,
    borderStartColor: colors.divider,
    borderStartWidth: StyleSheet.hairlineWidth,
  },
  statDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statText: {
    gap: 0,
  },
  list: {
    gap: 0,
  },
  empty: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  footerRow: {
    paddingHorizontal: spacing.md,
  },
  footnote: {
    textAlign: 'center',
  },
  refresh: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
});
