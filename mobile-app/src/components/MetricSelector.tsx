import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';
import type { VitalMetric } from '@/utils/vitals';
import { VITAL_METRICS } from '@/utils/vitals';
import { AppText } from './AppText';

interface MetricSelectorProps {
  value: VitalMetric;
  onChange: (metric: VitalMetric) => void;
}

export function MetricSelector({ value, onChange }: MetricSelectorProps) {
  return (
    <View accessibilityRole="tablist" style={styles.wrap}>
      {VITAL_METRICS.map((metric) => {
        const selected = metric.key === value;
        return (
          <Pressable
            accessibilityLabel={metric.label}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={metric.key}
            onPress={() => onChange(metric.key)}
            testID={`metric-${metric.key}`}
            style={({ pressed }) => [
              styles.option,
              selected && styles.optionSelected,
              pressed && !selected && styles.optionPressed,
            ]}
          >
            <AppText
              style={selected ? styles.labelSelected : undefined}
              tone={selected ? 'inverse' : 'muted'}
              variant="label"
            >
              {metric.shortLabel}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xs,
  },
  option: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
  },
  optionSelected: {
    backgroundColor: colors.deepTeal,
  },
  optionPressed: {
    backgroundColor: colors.mintFaint,
  },
  labelSelected: {
    color: colors.white,
  },
});
