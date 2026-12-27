import { Redirect, router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BootSplash } from '@/components/BootSplash';
import { BrandMark } from '@/components/BrandMark';
import { ChoiceCard } from '@/components/ChoiceCard';
import { Screen } from '@/components/Screen';
import { useSession } from '@/state/SessionProvider';
import { colors, radius, spacing } from '@/theme';

export default function WelcomeScreen() {
  const { status, account } = useSession();

  if (status === 'restoring') {
    return <BootSplash message="بنفتح حسابك..." />;
  }
  if (status === 'signedIn' && account) {
    return (
      <Redirect href={account.role === 'caregiver' ? '/caregiver' : '/elder'} />
    );
  }

  return (
    <Screen>
      <View style={styles.hero}>
        <BrandMark inverse size={52} />
        <AppText style={styles.heroTitle} tone="mint" variant="title">
          EVIVor
        </AppText>
        <AppText style={styles.heroLine} tone="inverse" variant="heading">
          السوار بيراقب، وإنت مطمّن.
        </AppText>
        <AppText tone="inverseMuted" variant="caption">
          رعاية بسيطة للي بتحبهم، من غير تعقيد.
        </AppText>
      </View>

      <View style={styles.intro}>
        <AppText variant="title">إنت مين هنا؟</AppText>
        <AppText tone="muted" variant="body">
          اختيارك بيحدد شكل التطبيق عندك، وتقدر تدخل بحسابك في أي وقت.
        </AppText>
      </View>

      <ChoiceCard
        description="متابعة القراءات والتنبيهات وفريق الرعاية."
        icon="people"
        onPress={() =>
          router.push({ pathname: '/auth/login', params: { role: 'caregiver' } })
        }
        testID="choose-caregiver"
        title="أنا من فريق الرعاية"
      />
      <ChoiceCard
        description="شاشة كبيرة وبسيطة، وفيها زرار طلب المساعدة."
        icon="heart"
        onPress={() =>
          router.push({ pathname: '/auth/login', params: { role: 'elder' } })
        }
        testID="choose-elder"
        title="أنا صاحب الجهاز"
      />

      <AppText align="center" style={styles.footnote} tone="subtle" variant="caption">
        التطبيق بيحفظ حسابك على الموبايل بأمان، وبيفتحك على تجربتك على طول.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.deepTeal,
    borderRadius: radius.xxl,
    padding: spacing.xxl,
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  heroTitle: {
    marginTop: spacing.sm,
  },
  heroLine: {
    marginTop: spacing.xs,
  },
  intro: {
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  footnote: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
