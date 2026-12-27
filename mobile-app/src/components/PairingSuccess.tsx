import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { BrandMark } from '@/components/BrandMark';
import { colors, radius, spacing } from '@/theme';

interface PairingSuccessProps {
  elderName: string;
}

export function PairingSuccess({ elderName }: PairingSuccessProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.iconWrap}>
        <BrandMark inverse size={54} />
      </View>
      <AppText align="center" variant="title">
        تم الربط بنجاح
      </AppText>
      <AppText align="center" tone="muted" variant="body">
        بقيت من فريق رعاية <AppText variant="bodyStrong">{elderName}</AppText>،
        وتقدر تتابع كل حاجة من هنا.
      </AppText>
      <View style={styles.actions}>
        <Button
          label="افتح لوحة المتابعة"
          onPress={() => router.replace('/caregiver')}
          testID="open-elder-dashboard"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxl,
  },
  iconWrap: {
    width: 96,
    height: 96,
    borderRadius: radius.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.deepTeal,
    marginBottom: spacing.sm,
  },
  actions: {
    alignSelf: 'stretch',
    paddingTop: spacing.md,
  },
});
