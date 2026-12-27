import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import { AppText } from '@/components/AppText';
import { colors, spacing } from '@/theme';
import { directionalIcon } from '@/utils/labels';

interface BackLinkProps {
  label?: string;
  onPress?: () => void;
}

export function BackLink({ label = 'رجوع', onPress }: BackLinkProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={10}
      onPress={onPress ?? (() => router.back())}
      style={styles.back}
    >
      <Ionicons color={colors.teal} name={directionalIcon('back')} size={22} />
      <AppText tone="teal" variant="label">
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    minHeight: 40,
  },
});
