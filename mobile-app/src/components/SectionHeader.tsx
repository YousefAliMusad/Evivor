import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';
import { AppText } from './AppText';

interface SectionHeaderProps {
  title: string;
  caption?: string;
  right?: ReactNode;
  first?: boolean;
}

export function SectionHeader({
  title,
  caption,
  right,
  first = false,
}: SectionHeaderProps) {
  return (
    <View style={[styles.wrap, !first && styles.spaced]}>
      <View style={styles.row}>
        <AppText style={styles.title} tone="teal" variant="overline">
          {title}
        </AppText>
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
      {caption ? (
        <AppText tone="subtle" variant="caption">
          {caption}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 2,
  },
  spaced: {
    marginTop: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {},
  right: {
    alignItems: 'flex-end',
  },
});
