import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

interface BrandMarkProps {
  size?: number;
  inverse?: boolean;
}

// Two interlocking rings: the wearable and the family, linked.
export function BrandMark({ size = 40, inverse = false }: BrandMarkProps) {
  const ring = Math.round(size * 0.62);
  const border = Math.max(2, Math.round(size * 0.085));
  const offset = Math.round(size * 0.05);
  const vertical = Math.round((size - ring) / 2);

  return (
    <View style={[styles.box, { width: size, height: size }]}>
      <View
        style={{
          position: 'absolute',
          top: vertical,
          left: offset,
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: border,
          borderColor: inverse ? colors.mint : colors.teal,
        }}
      />
      <View
        style={{
          position: 'absolute',
          top: vertical,
          right: offset,
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: border,
          borderColor: inverse ? 'rgba(159, 227, 203, 0.5)' : colors.mint,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'relative',
  },
});
