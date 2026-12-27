import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppHeader } from '@/components/AppHeader';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { DemoNotice } from '@/components/DemoNotice';
import { MetricSelector } from '@/components/MetricSelector';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { StatusPill } from '@/components/StatusPill';
import { StateView } from '@/components/StateView';
import { TrendChart } from '@/components/TrendChart';
import { useCareData } from '@/state/CareProvider';
import { colors, spacing } from '@/theme';
import type { IoniconName } from '@/types/icons';
import {
  sortReadingsOldestFirst,
} from '@/utils/careSelectors';
import {
  formatClockTime,
  formatRelativeTime,
} from '@/utils/format';
import {
  getVitalMetric,
  isMeasuredTemperature,
  isMeasuredVital,
  type VitalMetric,
} from '@/utils/vitals';

export default function HistoryScreen() {
  const { snapshot, refresh } = useCareData();
  const [metricKey, setMetricKey] = useState<VitalMetric>('heartRate');

  const metric = getVitalMetric(metricKey);
  const ordered = sortReadingsOldestFirst(snapshot.readings);

  const values = ordered
    .map((reading) => ({ reading, value: metric.getValue(reading) }))
    .filter(
      (item): item is { reading: (typeof ordered)[number]; value: number } =>
        item.value !== null,
    );

  const points = values.map(({ reading, value }) => ({
    id: reading.id,
    value,
    timeLabel: formatClockTime(reading.recordedAt),
  }));

  const latest = values[values.length - 1];
  const first = values[0];
  const average =
    values.length > 0
      ? values.reduce((total, item) => total + item.value, 0) / values.length
      : null;
  const minValue = values.length > 0 ? Math.min(...points.map((p) => p.value)) : null;
  const maxValue = values.length > 0 ? Math.max(...points.map((p) => p.value)) : null;

  const delta = latest && first ? latest.value - first.value : 0;
  const stableTolerance = metricKey === 'temperature' ? 0.05 : 0.5;
  const trend: 'up' | 'down' | 'stable' =
    Math.abs(delta) <= stableTolerance ? 'stable' : delta > 0 ? 'up' : 'down';
  const trendIcon: IoniconName =
    trend === 'up' ? 'trending-up' : trend === 'down' ? 'trending-down' : 'remove';
  const trendText =
    trend === 'stable'
      ? 'القراءات ثابتة تقريبًا في الفترة دي.'
      : `${trend === 'up' ? 'زادت' : 'قلّت'} ${metric.formatValue(Math.abs(delta))} ${metric.unit} من أول قراءة في الفترة.`;

  const recent = [...values.slice(-6)].reverse();

  return (
    <Screen>
      <AppHeader
        demo={snapshot.isDemo}
        subtitle={`قراءات ${snapshot.profile.fullName} في آخر 12 ساعة`}
        title="السجل"
      />

      {snapshot.isDemo ? (
        <DemoNotice text="القراءات اللي هنا تجريبية، ومش متقاسة من سوار حقيقي." />
      ) : null}

      <MetricSelector onChange={setMetricKey} value={metricKey} />

      {values.length === 0 || !latest || average === null || minValue === null || maxValue === null ? (
        <StateView
          action={
            <AppText
              accessibilityRole="button"
              align="center"
              onPress={() => {
                void refresh();
              }}
              tone="teal"
              variant="label"
            >
              تحديث القراءات
            </AppText>
          }
          icon="analytics-outline"
          message="أول ما السوار يبعت قراءات في الفترة دي هتظهر هنا."
          title="مفيش قراءات للفترة دي"
        />
      ) : (
        <>
          <Card style={styles.summaryCard}>
            <View style={styles.summaryTop}>
              <View style={styles.summaryMain}>
                <AppText tone="teal" variant="overline">
                  {metric.label}
                </AppText>
                <View style={styles.valueRow}>
                  <AppText style={styles.value} variant="metric">
                    {metric.formatValue(latest.value)}
                  </AppText>
                  <AppText tone="muted" variant="label">
                    {metric.unit}
                  </AppText>
                </View>
                <AppText tone="muted" variant="caption">
                  {`آخر قراءة ${formatRelativeTime(latest.reading.recordedAt)}`}
                </AppText>
              </View>
              <View style={styles.summaryIcon}>
                <Ionicons color={colors.teal} name={metric.icon} size={22} />
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.statsRow}>
              <View style={styles.statCell}>
                <AppText tone="subtle" variant="caption">
                  المتوسط
                </AppText>
                <AppText variant="bodyStrong">
                  {`${metric.formatValue(average)} ${metric.unit}`}
                </AppText>
              </View>
              <View style={[styles.statCell, styles.statDivider]}>
                <AppText tone="subtle" variant="caption">
                  أقل
                </AppText>
                <AppText variant="bodyStrong">
                  {`${metric.formatValue(minValue)} ${metric.unit}`}
                </AppText>
              </View>
              <View style={[styles.statCell, styles.statDivider]}>
                <AppText tone="subtle" variant="caption">
                  أعلى
                </AppText>
                <AppText variant="bodyStrong">
                  {`${metric.formatValue(maxValue)} ${metric.unit}`}
                </AppText>
              </View>
            </View>

            <View style={styles.trendRow}>
              <Ionicons color={colors.teal} name={trendIcon} size={17} />
              <AppText style={styles.trendText} tone="muted" variant="caption">
                {trendText}
              </AppText>
            </View>
          </Card>

          <Card flat style={styles.chartCard}>
            <View style={styles.chartHeader}>
              <AppText variant="heading">تطور آخر 12 ساعة</AppText>
              <StatusPill
                label={snapshot.isDemo ? 'قراءات تجريبية' : 'قراءات حقيقية'}
                showDot={false}
                tone={snapshot.isDemo ? 'warning' : 'success'}
              />
            </View>
            <TrendChart
              accessibilityLabel={`تطور ${metric.label} على ${values.length} قراءة. الأقل ${metric.formatValue(minValue)} ${metric.unit} والأعلى ${metric.formatValue(maxValue)} ${metric.unit}.`}
              formatValue={metric.formatValue}
              points={points}
            />
            <AppText tone="subtle" variant="caption">
              {`كل عمود قراءة مسجلة. آخر قراءة ${formatClockTime(latest.reading.recordedAt)}.`}
            </AppText>
          </Card>

          <SectionHeader
            right={
              <AppText tone="subtle" variant="caption">
                الأحدث الأول
              </AppText>
            }
            title="آخر القراءات"
          />

          <Card flat padded={false} style={styles.tableCard}>
            <View style={styles.tableHeader}>
              <AppText style={styles.timeCell} tone="muted" variant="caption">
                الوقت
              </AppText>
              <AppText style={styles.headingCell} tone="muted" variant="caption">
                النبض
              </AppText>
              <AppText style={styles.headingCell} tone="muted" variant="caption">
                الأكسجين
              </AppText>
              <AppText style={styles.headingCell} tone="muted" variant="caption">
                الحرارة
              </AppText>
            </View>
            {recent.map(({ reading }) => (
              <View key={reading.id} style={styles.tableRow}>
                <AppText style={styles.timeCell} tone="muted" variant="caption">
                  {formatClockTime(reading.recordedAt)}
                </AppText>
                <AppText style={styles.cell} variant="bodyStrong">
                  {isMeasuredVital(reading.heartRateBpm)
                    ? String(reading.heartRateBpm)
                    : '—'}
                </AppText>
                <AppText style={styles.cell} variant="bodyStrong">
                  {isMeasuredVital(reading.spo2Percent)
                    ? `${reading.spo2Percent}%`
                    : '—'}
                </AppText>
                <AppText style={styles.cell} variant="bodyStrong">
                  {isMeasuredTemperature(reading.bodyTemperatureC)
                    ? `${reading.bodyTemperatureC.toFixed(2)}°`
                    : '—'}
                </AppText>
              </View>
            ))}
          </Card>
        </>
      )}

      <AppText align="center" style={styles.footnote} tone="subtle" variant="caption">
        البيانات دي للعرض بس، ومش تشخيص طبي ولا نصيحة طبية.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    gap: spacing.md,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  summaryMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  value: {
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  summaryIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.mintFaint,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.divider,
  },
  statsRow: {
    flexDirection: 'row',
  },
  statCell: {
    flex: 1,
    gap: 2,
  },
  statDivider: {
    borderStartColor: colors.divider,
    borderStartWidth: StyleSheet.hairlineWidth,
    paddingStart: spacing.md,
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  trendText: {
    flex: 1,
  },
  chartCard: {
    gap: spacing.md,
    borderColor: colors.border,
    borderWidth: 1,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  tableCard: {
    borderColor: colors.border,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.mintFaint,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 46,
  },
  timeCell: {
    flex: 1.2,
  },
  headingCell: {
    flex: 1,
    textAlign: 'right',
  },
  cell: {
    flex: 1,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  footnote: {
    paddingHorizontal: spacing.md,
  },
});
