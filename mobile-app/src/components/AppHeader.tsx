import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';
import { AppText } from './AppText';
import { BrandMark } from './BrandMark';
import { DemoBadge } from './DemoBadge';

interface AppHeaderProps {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  demo?: boolean;
}

export function AppHeader({ title, subtitle, right, demo = false }: AppHeaderProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.brandRow}>
        <BrandMark size={26} />
        <AppText style={styles.brand} tone="teal" variant="bodyStrong">
          EVIVor
        </AppText>
        <View style={styles.spacer} />
        {right ?? (demo ? <DemoBadge /> : null)}
      </View>
      <AppText accessibilityRole="header" style={styles.title} variant="title">
        {title}
      </AppText>
      {subtitle ? (
        <AppText style={styles.subtitle} tone="muted" variant="body">
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingTop: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  brand: {
    fontSize: 17,
    lineHeight: 26,
    color: colors.deepTeal,
  },
  spacer: {
    flex: 1,
  },
  title: {
    color: colors.deepTeal,
  },
  subtitle: {
    marginTop: spacing.xs,
  },
});
