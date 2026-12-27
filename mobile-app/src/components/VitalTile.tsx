import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';
import type { IoniconName } from '@/types/icons';
import { AppText } from './AppText';

interface VitalTileProps {
  label: string;
  value: string;
  unit: string;
  icon: IoniconName;
  accessibilityLabel: string;
  last?: boolean;
}

export function VitalTile({
  label,
  value,
  unit,
  icon,
  accessibilityLabel,
  last = false,
}: VitalTileProps) {
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={[styles.tile, !last && styles.divider]}
    >
      <View style={styles.labelRow}>
        <Ionicons color={colors.tealSoft} name={icon} size={15} />
        <AppText numberOfLines={1} tone="muted" variant="caption">
          {label}
        </AppText>
      </View>
      <View style={styles.valueRow}>
        <AppText
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          numberOfLines={1}
          style={styles.value}
          variant="metric"
        >
          {value}
        </AppText>
        <AppText style={styles.unit} tone="subtle" variant="caption">
          {unit}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs + 2,
    paddingVertical: spacing.xs,
  },
  divider: {
    borderStartColor: colors.divider,
    borderStartWidth: StyleSheet.hairlineWidth,
    paddingStart: spacing.md,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  value: {
    flexShrink: 1,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  unit: {
    flexShrink: 0,
  },
});
