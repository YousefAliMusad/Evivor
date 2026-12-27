import type { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { cardShadow, colors, radius, spacing } from '@/theme';

interface CardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  tone?: 'surface' | 'mint' | 'ivory' | 'deep';
  flat?: boolean;
}

const BACKGROUND = {
  surface: colors.surface,
  mint: colors.mintFaint,
  ivory: colors.ivoryDeep,
  deep: colors.deepTeal,
} as const;

export function Card({
  children,
  style,
  padded = true,
  tone = 'surface',
  flat = false,
}: CardProps) {
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: BACKGROUND[tone] },
        tone === 'surface' && !flat && cardShadow,
        tone !== 'surface' && styles.noBorder,
        padded && styles.padded,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
  },
  noBorder: {
    borderWidth: 0,
  },
  padded: {
    padding: spacing.lg + 2,
  },
});
