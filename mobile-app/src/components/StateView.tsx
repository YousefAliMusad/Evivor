import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';
import type { IoniconName } from '@/types/icons';
import { AppText } from './AppText';

interface StateViewProps {
  icon: IoniconName;
  title: string;
  message?: string;
  tone?: 'neutral' | 'critical';
  action?: ReactNode;
}

export function StateView({
  icon,
  title,
  message,
  tone = 'neutral',
  action,
}: StateViewProps) {
  const critical = tone === 'critical';
  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.iconWrap,
          {
            backgroundColor: critical
              ? colors.criticalSoft
              : colors.mintFaint,
          },
        ]}
      >
        <Ionicons
          color={critical ? colors.critical : colors.teal}
          name={icon}
          size={28}
        />
      </View>
      <AppText align="center" variant="heading">
        {title}
      </AppText>
      {message ? (
        <AppText align="center" tone="muted" variant="body">
          {message}
        </AppText>
      ) : null}
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

interface InlineErrorProps {
  message: string;
}

export function InlineError({ message }: InlineErrorProps) {
  return (
    <View accessibilityRole="alert" style={styles.banner}>
      <Ionicons color={colors.critical} name="alert-circle" size={18} />
      <AppText style={styles.bannerText} tone="critical" variant="caption">
        {message}
      </AppText>
    </View>
  );
}

interface InlineSuccessProps {
  message: string;
}

export function InlineSuccess({ message }: InlineSuccessProps) {
  return (
    <View accessibilityRole="alert" style={styles.successBanner}>
      <Ionicons color={colors.success} name="checkmark-circle" size={18} />
      <AppText style={styles.bannerText} tone="success" variant="caption">
        {message}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  action: {
    marginTop: spacing.md,
    alignSelf: 'stretch',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.criticalSoft,
    borderColor: '#F0CDC2',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.successSoft,
    borderColor: '#CBE7DB',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  bannerText: {
    flex: 1,
  },
});
