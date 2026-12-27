import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, layout } from '@/theme';

interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  background?: 'ivory' | 'ivoryDeep' | 'deep';
  footer?: ReactNode;
  contentStyle?: object;
}

const BACKGROUND = {
  ivory: colors.ivory,
  ivoryDeep: colors.ivoryDeep,
  deep: colors.deepTeal,
} as const;

export function Screen({
  children,
  scroll = true,
  padded = true,
  background = 'ivory',
  footer,
  contentStyle,
}: ScreenProps) {
  const body = padded ? (
    <View style={[styles.inner, contentStyle]}>{children}</View>
  ) : (
    children
  );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safe, { backgroundColor: BACKGROUND[background] }]}
    >
      {scroll ? (
        <ScrollView
          contentContainerStyle={[
            styles.content,
            padded && styles.contentPadded,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {body}
        </ScrollView>
      ) : (
        body
      )}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
  },
  contentPadded: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
    paddingBottom: 40,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    gap: layout.contentGap,
  },
  footer: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.ivory,
  },
});
