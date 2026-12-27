import qrcode from 'qrcode-generator';
import { StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';

interface QrCodeProps {
  value: string;
  size?: number;
}

const QUIET_MODULES = 2;

// Rendered module by module so the code stays sharp without an image asset.
export function QrCode({ value, size = 232 }: QrCodeProps) {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const total = count + QUIET_MODULES * 2;
  const cell = Math.floor(size / total);
  const side = cell * total;
  const quiet = cell * QUIET_MODULES;

  return (
    <View
      accessible
      accessibilityLabel="كود QR لربط أحد أفراد العيلة"
      testID="qr-code-frame"
      style={[styles.frame, { width: side, height: side }]}
    >
      <View
        testID="qr-code-matrix"
        style={{
          width: side - quiet * 2,
          height: side - quiet * 2,
          direction: 'ltr',
        }}
      >
        {Array.from({ length: count }, (_, row) => (
          <View key={row} testID="qr-code-row" style={styles.row}>
            {Array.from({ length: count }, (_, col) => (
              <View
                key={col}
                style={{
                  width: cell,
                  height: cell,
                  backgroundColor: qr.isDark(row, col)
                    ? colors.deepTeal
                    : colors.white,
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    alignSelf: 'center',
    marginVertical: spacing.xs,
    // A QR matrix must never mirror when the app forces RTL.
    direction: 'ltr',
  },
  row: {
    flexDirection: 'row',
    direction: 'ltr',
  },
});
