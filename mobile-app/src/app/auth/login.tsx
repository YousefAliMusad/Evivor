import { Ionicons } from '@expo/vector-icons';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BootSplash } from '@/components/BootSplash';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { InlineError } from '@/components/StateView';
import { TextField } from '@/components/TextField';
import { useSession } from '@/state/SessionProvider';
import { colors, spacing } from '@/theme';
import { friendlyError } from '@/utils/errors';
import {
  isValidEgyptianPhone,
  normalizePhoneInput,
} from '@/utils/validation';

export default function LoginScreen() {
  const { role } = useLocalSearchParams<{ role?: string }>();
  const isElder = role === 'elder';
  const { status, account, signIn } = useSession();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'restoring') {
    return <BootSplash message="بنفتح حسابك..." />;
  }
  if (status === 'signedIn' && account) {
    return (
      <Redirect href={account.role === 'caregiver' ? '/caregiver' : '/elder'} />
    );
  }

  const submit = async () => {
    if (submitting) {
      return;
    }
    if (!isValidEgyptianPhone(phone)) {
      setError('اكتب رقم موبايل مصري صحيح، زي 01012345678.');
      return;
    }
    if (!password) {
      setError('اكتب كلمة السر.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const next = await signIn(normalizePhoneInput(phone), password);
      router.replace(next.role === 'caregiver' ? '/caregiver' : '/elder');
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <Screen>
        <Pressable
          accessibilityLabel="رجوع"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => router.back()}
          style={styles.back}
        >
          <Ionicons color={colors.teal} name="arrow-forward" size={22} />
          <AppText tone="teal" variant="label">
            رجوع
          </AppText>
        </Pressable>

        <View style={styles.head}>
          <BrandMark size={44} />
          <AppText variant="title">أهلاً بيك تاني</AppText>
          <AppText tone="muted" variant="body">
            {isElder
              ? 'سجّل دخول عشان تشوف حالة سوارك وتطلب مساعدة لو احتجت.'
              : 'سجّل دخول عشان تتابع اللي بتحبهم وتطمن عليهم.'}
          </AppText>
        </View>

        {error ? <InlineError message={error} /> : null}

        <TextField
          autoComplete="tel"
          keyboardType="phone-pad"
          label="رقم الموبايل"
          ltr
          onChangeText={setPhone}
          placeholder="01012345678"
          returnKeyType="next"
          testID="login-phone"
          value={phone}
        />
        <TextField
          autoComplete="current-password"
          label="كلمة السر"
          onChangeText={setPassword}
          onSubmitEditing={() => {
            void submit();
          }}
          returnKeyType="done"
          secure
          testID="login-password"
          value={password}
        />

        <Button
          label="دخول"
          loading={submitting}
          loadingLabel="بندخل..."
          onPress={() => {
            void submit();
          }}
          testID="login-submit"
        />

        <View style={styles.switchRow}>
          <AppText tone="muted" variant="body">
            معندكش حساب؟
          </AppText>
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              router.push({
                pathname: '/auth/register',
                params: { role: isElder ? 'elder' : 'caregiver' },
              })
            }
          >
            <AppText tone="teal" variant="bodyStrong">
              اعمل حساب جديد
            </AppText>
          </Pressable>
        </View>

        <View style={styles.roleRow}>
          <AppText tone="subtle" variant="caption">
            إنت بتدخل كـ
          </AppText>
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              router.replace({
                pathname: '/auth/login',
                params: { role: isElder ? 'caregiver' : 'elder' },
              })
            }
          >
            <AppText tone="teal" variant="caption">
              {isElder ? 'من فريق الرعاية' : 'صاحب الجهاز'}
            </AppText>
          </Pressable>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    minHeight: 40,
  },
  head: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
});
