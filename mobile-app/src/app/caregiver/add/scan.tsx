import { Ionicons } from '@expo/vector-icons';
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { PairingSuccess } from '@/components/PairingSuccess';
import { Screen } from '@/components/Screen';
import { InlineError, StateView } from '@/components/StateView';
import { useRedemption } from '@/state/useRedemption';
import { colors, radius, spacing } from '@/theme';

export default function ScanQrScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const { status, elder, message, redeem, reset } = useRedemption();
  const askedRef = useRef(false);
  const lockRef = useRef(false);

  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain) {
      return;
    }
    if (askedRef.current) {
      return;
    }
    askedRef.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  const handleScan = (result: BarcodeScanningResult) => {
    const token = result.data?.trim();
    if (lockRef.current || !token) {
      return;
    }
    lockRef.current = true;
    void redeem({ token });
  };

  const retry = () => {
    reset();
    lockRef.current = false;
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
        <AppText variant="title">امسح كود QR</AppText>
        <AppText tone="muted" variant="body">
          خلّي الكود اللي على شاشة صاحب الجهاز جوه الإطار. بنقرأ الكود مرة
          واحدة بس.
        </AppText>
      </View>

      {status === 'error' ? <InlineError message={message ?? ''} /> : null}

      {permission === null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.teal} />
          <AppText tone="muted" variant="body">
            بنجهز الكاميرا...
          </AppText>
        </View>
      ) : !permission.granted ? (
        <StateView
          action={
            permission.canAskAgain ? (
              <Button
                label="اسمح باستخدام الكاميرا"
                onPress={() => {
                  void requestPermission();
                }}
              />
            ) : (
              <Button
                label="أدخل الرمز يدويًا بدلًا منها"
                onPress={() => router.replace('/caregiver/add/code')}
              />
            )
          }
          icon="camera-outline"
          message={
            permission.canAskAgain
              ? 'الكاميرا بتتفتح بس وقت مسح كود الربط.'
              : 'الكاميرا مقفولة لإعدادات التطبيق. تقدر تدخل الرمز يدويًا.'
          }
          title="محتاجين إذن الكاميرا"
        />
      ) : (
        <View style={styles.cameraWrap}>
          <CameraView
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            facing="back"
            onBarcodeScanned={status === 'submitting' ? undefined : handleScan}
            style={StyleSheet.absoluteFill}
            testID="qr-camera"
          />
          <View pointerEvents="none" style={styles.cornerTopStart} />
          <View pointerEvents="none" style={styles.cornerTopEnd} />
          <View pointerEvents="none" style={styles.cornerBottomStart} />
          <View pointerEvents="none" style={styles.cornerBottomEnd} />
          {status === 'submitting' ? (
            <View style={styles.submitting}>
              <ActivityIndicator color={colors.white} />
              <AppText tone="inverse" variant="bodyStrong">
                بنربط الحساب...
              </AppText>
            </View>
          ) : null}
        </View>
      )}

      {status === 'submitting' ? (
        <Button
          disabled
          label="بنربط الحساب..."
          loading
          onPress={() => undefined}
        />
      ) : status === 'error' ? (
        <Button label="جرّب تاني" onPress={retry} variant="secondary" />
      ) : (
        <Button
          icon="keypad-outline"
          label="أدخل الرمز يدويًا"
          onPress={() => router.replace('/caregiver/add/code')}
          variant="ghost"
        />
      )}

      <View style={styles.privacy}>
        <Ionicons color={colors.subtle} name="shield-checkmark-outline" size={16} />
        <AppText style={styles.privacyText} tone="subtle" variant="caption">
          الكود بيحتوي على رمز عشوائي للربط بس، من غير أي بيانات طبية.
        </AppText>
      </View>
    </Screen>
  );
}

const cornerBase = {
  position: 'absolute' as const,
  width: 34,
  height: 34,
  borderColor: colors.mint,
};

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  loading: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxxl,
  },
  cameraWrap: {
    height: 320,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.deepTeal,
  },
  cornerTopStart: {
    ...cornerBase,
    top: 18,
    start: 18,
    borderTopWidth: 3,
    borderStartWidth: 3,
    borderTopStartRadius: radius.sm,
  },
  cornerTopEnd: {
    ...cornerBase,
    top: 18,
    end: 18,
    borderTopWidth: 3,
    borderEndWidth: 3,
    borderTopEndRadius: radius.sm,
  },
  cornerBottomStart: {
    ...cornerBase,
    bottom: 18,
    start: 18,
    borderBottomWidth: 3,
    borderStartWidth: 3,
    borderBottomStartRadius: radius.sm,
  },
  cornerBottomEnd: {
    ...cornerBase,
    bottom: 18,
    end: 18,
    borderBottomWidth: 3,
    borderEndWidth: 3,
    borderBottomEndRadius: radius.sm,
  },
  submitting: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(14, 59, 59, 0.72)',
  },
  privacy: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  privacyText: {
    flex: 1,
  },
});
