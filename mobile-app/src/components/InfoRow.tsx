import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';
import { AppText } from './AppText';

interface InfoRowProps {
  label: string;
  value?: string;
  right?: ReactNode;
  first?: boolean;
  multiline?: boolean;
}

export function InfoRow({
  label,
  value,
  right,
  first = false,
  multiline = false,
}: InfoRowProps) {
  return (
    <View style={[styles.row, !first && styles.divider, multiline && styles.multiline]}>
      <AppText tone="muted" variant="label">
        {label}
      </AppText>
      <View style={[styles.valueWrap, multiline && styles.valueWrapMultiline]}>
        {right ?? (
          <AppText style={styles.value} variant="bodyStrong">
            {value ?? '—'}
          </AppText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.lg,
    paddingVertical: spacing.sm + 4,
  },
  multiline: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 2,
  },
  divider: {
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  valueWrap: {
    flexShrink: 1,
    alignItems: 'flex-end',
  },
  valueWrapMultiline: {
    alignSelf: 'stretch',
    alignItems: 'flex-start',
  },
  value: {
    flexShrink: 1,
    textAlign: 'right',
  },
});
