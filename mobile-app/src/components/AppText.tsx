import { Text, type TextProps } from 'react-native';

import { colors, typeScale, type TypeVariant } from '@/theme';

export type TextTone =
  | 'ink'
  | 'muted'
  | 'subtle'
  | 'teal'
  | 'inverse'
  | 'inverseMuted'
  | 'mint'
  | 'critical'
  | 'warning'
  | 'success';

const TONE_COLOR: Record<TextTone, string> = {
  ink: colors.ink,
  muted: colors.muted,
  subtle: colors.subtle,
  teal: colors.teal,
  inverse: colors.white,
  inverseMuted: colors.onDeepMuted,
  mint: colors.mint,
  critical: colors.critical,
  warning: colors.warning,
  success: colors.success,
};

export interface AppTextProps extends TextProps {
  variant?: TypeVariant;
  tone?: TextTone;
  align?: 'start' | 'center' | 'end';
}

const ALIGN = { start: 'left', center: 'center', end: 'right' } as const;

// RN swaps left/right under RTL, so 'left' always means the reading start.
export function AppText({
  variant = 'body',
  tone = 'ink',
  align = 'start',
  style,
  ...rest
}: AppTextProps) {
  return (
    <Text
      {...rest}
      style={[
        typeScale[variant],
        { color: TONE_COLOR[tone], textAlign: ALIGN[align] },
        style,
      ]}
    />
  );
}
