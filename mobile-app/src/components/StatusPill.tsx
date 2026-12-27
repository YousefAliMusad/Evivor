import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';
import type { Tone } from '@/utils/labels';
import { AppText } from './AppText';

const TONES: Record<Tone, { background: string; foreground: string; dot: string }> = {
  success: {
    background: colors.successSoft,
    foreground: colors.success,
    dot: colors.success,
  },
  critical: {
    background: colors.criticalSoft,
    foreground: colors.critical,
    dot: colors.critical,
  },
  warning: {
    background: colors.warningSoft,
    foreground: colors.warning,
    dot: '#B7791F',
  },
  neutral: {
    background: colors.neutralSoft,
    foreground: colors.muted,
    dot: colors.subtle,
  },
  info: {
    background: colors.mintFaint,
    foreground: colors.teal,
    dot: colors.tealSoft,
  },
};

interface StatusPillProps {
  label: string;
  tone?: Tone;
  showDot?: boolean;
}

export function StatusPill({
  label,
  tone = 'neutral',
  showDot = true,
}: StatusPillProps) {
  const palette = TONES[tone];
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[styles.pill, { backgroundColor: palette.background }]}
    >
      {showDot ? (
        <View style={[styles.dot, { backgroundColor: palette.dot }]} />
      ) : null}
      <AppText
        style={{ color: palette.foreground }}
        variant="caption"
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
