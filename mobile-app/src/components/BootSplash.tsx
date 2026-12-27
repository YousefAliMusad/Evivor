import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BrandMark } from '@/components/BrandMark';
import { colors, spacing } from '@/theme';

export function BootSplash({ message }: { message: string }) {
  return (
    <View style={styles.boot}>
      <StatusBar style="light" />
      <BrandMark inverse size={64} />
      <AppText style={styles.brand} tone="mint" variant="title">
        EVIVor
      </AppText>
      <AppText tone="inverseMuted" variant="body">
        {message}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.deepTeal,
    padding: spacing.xxl,
  },
  brand: {
    marginTop: spacing.xs,
  },
});
