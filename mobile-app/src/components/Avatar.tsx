import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';
import { getInitials } from '@/utils/format';
import { AppText } from './AppText';

interface AvatarProps {
  name: string;
  size?: number;
  variant?: 'soft' | 'solid';
}

export function Avatar({ name, size = 44, variant = 'soft' }: AvatarProps) {
  const solid = variant === 'solid';
  return (
    <View
      style={[
        styles.base,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: solid ? colors.deepTeal : colors.mintSoft,
        },
      ]}
    >
      <AppText
        style={{
          fontSize: Math.round(size * 0.36),
          color: solid ? colors.mint : colors.teal,
          lineHeight: Math.round(size * 0.5),
        }}
        variant="bodyStrong"
      >
        {getInitials(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
