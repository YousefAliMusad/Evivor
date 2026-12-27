import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { colors, layout, radius, spacing } from '@/theme';
import type { IoniconName } from '@/types/icons';
import { AppText } from './AppText';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'inverse';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'regular' | 'large';
  icon?: IoniconName;
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
  testID?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const FOREGROUND: Record<ButtonVariant, string> = {
  primary: colors.white,
  secondary: colors.deepTeal,
  ghost: colors.teal,
  danger: colors.white,
  inverse: colors.deepTeal,
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'regular',
  icon,
  loading = false,
  loadingLabel,
  disabled = false,
  testID,
  accessibilityHint,
  style,
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const foreground = FOREGROUND[variant];
  const large = size === 'large';

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        large && styles.baseLarge,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'ghost' && styles.ghost,
        variant === 'danger' && styles.danger,
        variant === 'inverse' && styles.inverse,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} size="small" />
      ) : icon ? (
        <Ionicons color={foreground} name={icon} size={large ? 22 : 19} />
      ) : null}
      <AppText
        style={{ color: foreground }}
        variant={large ? 'elderAction' : 'bodyStrong'}
      >
        {loading ? (loadingLabel ?? label) : label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: layout.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg + 2,
    paddingVertical: spacing.md,
  },
  baseLarge: {
    minHeight: 58,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.xl,
  },
  primary: {
    backgroundColor: colors.deepTeal,
  },
  secondary: {
    backgroundColor: colors.mintFaint,
    borderColor: '#CFE7DB',
    borderWidth: 1,
  },
  ghost: {
    backgroundColor: 'transparent',
  },
  danger: {
    backgroundColor: colors.critical,
  },
  inverse: {
    backgroundColor: colors.mint,
  },
  pressed: {
    opacity: 0.88,
  },
  disabled: {
    opacity: 0.5,
  },
});
