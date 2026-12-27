import { StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';
import { AppText } from './AppText';

export interface TrendPoint {
  id: string;
  value: number;
  timeLabel: string;
}

interface TrendChartProps {
  points: TrendPoint[];
  formatValue: (value: number) => string;
  accessibilityLabel: string;
}

const PLOT_HEIGHT = 138;

export function TrendChart({
  points,
  formatValue,
  accessibilityLabel,
}: TrendChartProps) {
  if (points.length === 0) {
    return null;
  }

  const values = points.map((point) => point.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const padding = Math.max((rawMax - rawMin) * 0.12, 0.1);
  const domainMin = rawMin - padding;
  const domainMax = rawMax + padding;
  const domainSpan = domainMax - domainMin;
  const barHeight = (value: number) =>
    22 + ((value - domainMin) / domainSpan) * 104;

  const middleIndex = Math.floor(points.length / 2);
  const timeLabels = [
    points[0].timeLabel,
    points[middleIndex].timeLabel,
    points[points.length - 1].timeLabel,
  ].filter((label, index, all) => all.indexOf(label) === index);

  return (
    <View accessible accessibilityLabel={accessibilityLabel} style={styles.wrap}>
      <View style={styles.chartRow}>
        <View style={styles.axis}>
          <AppText align="end" tone="subtle" variant="caption">
            {formatValue(rawMax)}
          </AppText>
          <AppText align="end" tone="subtle" variant="caption">
            {formatValue(rawMin)}
          </AppText>
        </View>
        <View style={styles.plot}>
          <View pointerEvents="none" style={[styles.gridLine, { top: 0 }]} />
          <View pointerEvents="none" style={[styles.gridLine, { top: '50%' }]} />
          <View pointerEvents="none" style={[styles.gridLine, { bottom: 0 }]} />
          <View style={styles.bars}>
            {points.map((point, index) => {
              const isLatest = index === points.length - 1;
              return (
                <View key={point.id} style={styles.track}>
                  <View
                    style={[
                      styles.bar,
                      {
                        height: barHeight(point.value),
                        backgroundColor: isLatest
                          ? colors.teal
                          : colors.mint,
                      },
                    ]}
                  />
                </View>
              );
            })}
          </View>
        </View>
      </View>
      <View style={styles.timeRow}>
        {timeLabels.map((label) => (
          <AppText key={label} tone="subtle" variant="caption">
            {label}
          </AppText>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  chartRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  axis: {
    width: 36,
    height: PLOT_HEIGHT,
    justifyContent: 'space-between',
    paddingVertical: 1,
  },
  plot: {
    flex: 1,
    height: PLOT_HEIGHT,
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bars: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  track: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '68%',
    minWidth: 4,
    maxWidth: 18,
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginStart: 44,
  },
});
