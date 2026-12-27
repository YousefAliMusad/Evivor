import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { ChoiceCard } from '@/components/ChoiceCard';
import { Screen } from '@/components/Screen';
import { useSession } from '@/state/SessionProvider';
import { spacing } from '@/theme';

export default function AddElderScreen() {
  const { signOut } = useSession();

  return (
    <Screen>
      <BackLink
        label="إغلاق"
        onPress={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/caregiver');
          }
        }}
      />

      <View style={styles.head}>
        <AppText variant="title">إضافة شخص</AppText>
        <AppText tone="muted" variant="body">
          على موبايل صاحب الجهاز، افتح «ربط أحد أفراد العيلة» واعرض الكود هنا.
          الكود بيكون صالح 10 دقايق وبيشتغل مرة واحدة.
        </AppText>
      </View>

      <ChoiceCard
        description="أسرع طريقة: وجّه الكاميرا ناحية الكود اللي على شاشته."
        icon="qr-code-outline"
        onPress={() => router.push('/caregiver/add/scan')}
        testID="add-scan"
        title="امسح كود QR"
      />
      <ChoiceCard
        description="اكتب الـ 8 حروف والأرقام اللي على شاشته يدويًا."
        icon="keypad-outline"
        onPress={() => router.push('/caregiver/add/code')}
        testID="add-code"
        title="أدخل الرمز يدويًا"
      />

      <AppText align="center" style={styles.note} tone="subtle" variant="caption">
        الربط بيتم على طول من غير خطوة موافقة إضافية، وصاحب الجهاز يقدر
        يشيلك من فريق الرعاية في أي وقت.
      </AppText>

      <Button
        label="تسجيل الخروج"
        onPress={() => {
          void signOut();
        }}
        variant="ghost"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  note: {
    paddingHorizontal: spacing.lg,
  },
});
