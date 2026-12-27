import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { PairingSuccess } from '@/components/PairingSuccess';
import { Screen } from '@/components/Screen';
import { InlineError } from '@/components/StateView';
import { TextField } from '@/components/TextField';
import { useRedemption } from '@/state/useRedemption';
import { spacing } from '@/theme';

const CODE_LENGTH = 8;
const CODE_ALPHABET = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;

export default function EnterCodeScreen() {
  const { status, elder, message, redeem, reset } = useRedemption();
  const [code, setCode] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = () => {
    const cleaned = code.trim();
    if (cleaned.length !== CODE_LENGTH) {
      setLocalError(`الرمز لازم يكون ${CODE_LENGTH} حروف أو أرقام.`);
      return;
    }
    setLocalError(null);
    void redeem({ code: cleaned });
  };

  if (status === 'success' && elder) {
    return (
      <Screen scroll>
        <BackLink label="رجوع" onPress={() => router.back()} />
        <PairingSuccess elderName={elder.fullName} />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <BackLink label="رجوع" onPress={() => router.back()} />
      <View style={styles.head}>
        <AppText variant="title">إدخال الرمز يدويًا</AppText>
        <AppText tone="muted" variant="body">
          اكتب الـ {CODE_LENGTH} حروف والأرقام اللي بتظهر تحت كود QR على شاشة
          صاحب الجهاز.
        </AppText>
      </View>

      {status === 'error' ? <InlineError message={message ?? ''} /> : null}

      <TextField
        autoCapitalize="characters"
        error={localError}
        hint={`${CODE_LENGTH} حروف أو أرقام، من غير 0 و1.`}
        label="رمز الربط"
        ltr
        maxLength={CODE_LENGTH}
        onChangeText={(value) => {
          setCode(
            value
              .toUpperCase()
              .replace(CODE_ALPHABET, '')
              .slice(0, CODE_LENGTH),
          );
          setLocalError(null);
        }}
        onSubmitEditing={submit}
        placeholder="ABCD2345"
        returnKeyType="done"
        testID="pairing-code"
        value={code}
      />

      {status === 'error' ? (
        <Button
          label="جرّب تاني"
          onPress={() => {
            reset();
          }}
          variant="secondary"
        />
      ) : (
        <Button
          disabled={code.length !== CODE_LENGTH}
          label="ربط الحساب"
          loading={status === 'submitting'}
          loadingLabel="بنربط الحساب..."
          onPress={submit}
          testID="pairing-submit"
        />
      )}

      <Button
        icon="qr-code-outline"
        label="أو امسح كود QR"
        onPress={() => router.replace('/caregiver/add/scan')}
        variant="ghost"
      />

      <AppText align="center" tone="subtle" variant="caption">
        الرمز صالح 10 دقايق وبشتغل مرة واحدة. لو خلصت مدته، اطلب من صاحب
        الجهاز يعمل رمز جديد.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
});
