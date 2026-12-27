import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';
import type { IoniconName } from '@/types/icons';
import { AppText } from './AppText';

interface ChoiceCardProps {
  title: string;
  description: string;
  icon: IoniconName;
  onPress: () => void;
  testID?: string;
  selected?: boolean;
}

export function ChoiceCard({
  title,
  description,
  icon,
  onPress,
  testID,
  selected = false,
}: ChoiceCardProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.card,
        selected && styles.selected,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.icon}>
        <Ionicons color={colors.mint} name={icon} size={24} />
      </View>
      <View style={styles.text}>
        <AppText variant="heading">{title}</AppText>
        <AppText tone="muted" variant="caption">
          {description}
        </AppText>
      </View>
      <Ionicons color={colors.border} name="chevron-back" size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 96,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md + 2,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1.5,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  selected: {
    borderColor: colors.tealSoft,
    backgroundColor: colors.mintFaint,
  },
  pressed: {
    backgroundColor: colors.mintFaint,
  },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.deepTeal,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
