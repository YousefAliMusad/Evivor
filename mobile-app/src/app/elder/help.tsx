import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { InlineError } from '@/components/StateView';
import {
  acquireSosLocation,
  checkLocationPermission,
  openAppSettings,
  requestLocationPermission,
  type SosLocationOutcome,
} from '@/services/location';
import { getServices } from '@/services/registry';
import { colors, radius, spacing } from '@/theme';
import { friendlyError } from '@/utils/errors';
import { peopleCount } from '@/utils/format';

type Phase = 'idle' | 'confirm' | 'sending' | 'sent' | 'error';
type Permission = SosLocationOutcome['permission'] | null;

const PERMISSION_COPY: Record<Exclude<Permission, null>, string> = {
  granted: 'مسموح — هنبعت أقرب موقع متاح مع التنبيه.',
  undetermined: 'هنطلب إذن الموقع وقت أول طلب مساعدة.',
  denied: 'مقفول — تقدر تفتحه من إعدادات التطبيق.',
  unavailable: 'خدمة الموقع مش متاحة على الموبايل دلوقتي.',
};

export default function ElderHelpScreen() {
  const services = useMemo(() => getServices(), []);
  const [phase, setPhase] = useState<Phase>('idle');
  const [notified, setNotified] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<Permission>(null);
  const [locationResult, setLocationResult] = useState<SosLocationOutcome | null>(null);

  useEffect(() => {
    let cancelled = false;
    void checkLocationPermission().then((state) => {
      if (!cancelled) {
        setPermission(state);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const enableLocation = async () => {
    const next = await requestLocationPermission();
    setPermission(next);
    if (next !== 'granted') {
      openAppSettings();
    }
  };

  const send = async () => {
    setPhase('sending');
    setError(null);
    // A bounded fix attempt: if this fails or times out the SOS is still sent, without a location.
    const fix = await acquireSosLocation();
    setLocationResult(fix);
    setPermission(fix.permission);
    try {
      const result = await services.api.sendSos(fix.location);
      setNotified(result.notifiedCaregivers);
      setPhase('sent');
    } catch (sendError) {
      setError(friendlyError(sendError));
      setPhase('error');
    }
  };

  const callAmbulance = () => {
    void Linking.openURL('tel:123').catch(() => undefined);
  };

  const locationGranted = permission === 'granted';
  const needsPermission =
    permission === 'undetermined' || permission === 'denied';

  return (
    <Screen>
      <BackLink label="رجوع" onPress={() => router.back()} />

      <View style={styles.head}>
        <AppText variant="elderTitle">محتاج مساعدة؟</AppText>
        <AppText tone="muted" variant="elderBody">
          {phase === 'sent'
            ? 'خد نفسك، وحد من فريق الرعاية هيتواصل معاك قريب.'
            : 'لو محتاج حد جنبك، ابعت تنبيه لفريق الرعاية.'}
        </AppText>
      </View>

      {phase === 'sent' ? (
        <View style={styles.sentCard}>
          <Ionicons color={colors.success} name="checkmark-circle" size={64} />
          <AppText align="center" variant="elderTitle">
            تم إرسال طلب المساعدة
          </AppText>
          <AppText align="center" tone="muted" variant="elderBody">
            {notified > 0
              ? `اتنبّه ${peopleCount(notified)} من فريق الرعاية.`
              : 'التنبيه اتسجل عند فريق الرعاية، بس مقدرناش نبعت موبايلاتهم دلوقتي.'}
          </AppText>
          <AppText
            align="center"
            style={styles.locationResult}
            testID="sos-location-result"
            tone="muted"
            variant="caption"
          >
            {locationResult?.location
              ? locationResult.approximate
                ? 'تم إرفاق آخر موقع معروف لفريق الرعاية، وهو موقع تقريبي.'
                : 'تم إرفاق موقعك الحالي مع التنبيه لفريق الرعاية.'
              : 'التنبيه اتبعت من غير موقع، لأن التطبيق مقدرش يحدد مكانك.'}
          </AppText>
          <AppText align="center" tone="subtle" variant="label">
            الإشعار مش مضمون يوصل على طول، فلو الخطر مستعجل اتصل بالإسعاف.
          </AppText>
          <Button
            icon="call"
            label="اتصل بالإسعاف 123"
            onPress={callAmbulance}
            size="large"
            testID="sos-call-ambulance"
            variant="danger"
          />
          <Button
            label="رجوع للرئيسية"
            onPress={() => router.replace('/elder')}
            size="large"
            testID="sos-done"
            variant="secondary"
          />
        </View>
      ) : phase === 'error' ? (
        <View style={styles.stack}>
          <InlineError message={error ?? ''} />
          <Button
            label="جرّب تاني"
            onPress={() => {
              void send();
            }}
            size="large"
            testID="sos-retry"
          />
          <Button
            label="اتصل بالإسعاف 123"
            onPress={callAmbulance}
            size="large"
            variant="danger"
          />
        </View>
      ) : phase === 'confirm' || phase === 'sending' ? (
        <View style={styles.confirmCard}>
          <AppText align="center" variant="elderTitle">
            نبعت التنبيه دلوقتي؟
          </AppText>
          <AppText align="center" tone="muted" variant="elderBody">
            كل اللي مربوطين بحسابك هيوصلهم تنبيه إنك محتاج مساعدة.
          </AppText>
          <AppText align="center" tone="subtle" variant="caption">
            لو الموقع مسموح، هنبعت أقرب موقع متاح مع التنبيه عشان فريق الرعاية يلاقيك أسرع.
          </AppText>
          <Button
            label="أيوه، ابعت التنبيه"
            loading={phase === 'sending'}
            loadingLabel="بنبعت التنبيه..."
            onPress={() => {
              void send();
            }}
            size="large"
            testID="sos-confirm"
            variant="danger"
          />
          <Button
            disabled={phase === 'sending'}
            label="لأ، رجوع"
            onPress={() => setPhase('idle')}
            size="large"
            testID="sos-back"
            variant="secondary"
          />
        </View>
      ) : (
        <View style={styles.stack}>
          <Pressable
            accessibilityHint="هيطلب منك تأكيد قبل الإرسال"
            accessibilityLabel="طلب مساعدة"
            accessibilityRole="button"
            onPress={() => setPhase('confirm')}
            style={({ pressed }) => [styles.bigSos, pressed && styles.bigSosPressed]}
            testID="sos-request"
          >
            <Ionicons color={colors.white} name="hand-left" size={44} />
            <AppText style={styles.bigSosLabel} variant="elderDisplay">
              طلب مساعدة
            </AppText>
          </Pressable>
          <AppText align="center" tone="muted" variant="body">
            مش هيتبعت أي حاجة غير لما تأكد.
          </AppText>
        </View>
      )}

      {phase !== 'sent' && phase !== 'sending' ? (
        <>
          <View style={styles.locationCard}>
            <Ionicons
              color={locationGranted ? colors.teal : colors.subtle}
              name={locationGranted ? 'location' : 'location-outline'}
              size={22}
            />
            <View style={styles.locationText}>
              <AppText variant="label">الموقع وقت طلب المساعدة</AppText>
              <AppText
                testID="sos-location-status"
                tone="muted"
                variant="caption"
              >
                {permission ? PERMISSION_COPY[permission] : 'بنراجع إذن الموقع...'}
              </AppText>
            </View>
            {needsPermission ? (
              <Button
                label={permission === 'denied' ? 'الإعدادات' : 'اسمح'}
                onPress={() => {
                  void enableLocation();
                }}
                size="regular"
                style={styles.locationButton}
                testID="sos-location-enable"
                variant="secondary"
              />
            ) : null}
          </View>

          <View style={styles.emergency}>
            <Ionicons color={colors.critical} name="call-outline" size={22} />
            <AppText style={styles.emergencyText} variant="body">
              لو في خطر على حياتك، متستناش؛ اتصل بالإسعاف فورًا.
            </AppText>
            <Button
              label="123"
              onPress={callAmbulance}
              size="regular"
              style={styles.callButton}
              variant="danger"
            />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  stack: {
    gap: spacing.md,
  },
  bigSos: {
    minHeight: 210,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.critical,
    borderRadius: radius.xxl,
  },
  bigSosPressed: {
    backgroundColor: colors.criticalDeep,
  },
  bigSosLabel: {
    color: colors.white,
  },
  confirmCard: {
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg + 2,
  },
  sentCard: {
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.successSoft,
    borderRadius: radius.xl,
    padding: spacing.lg + 2,
  },
  emergency: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.mintFaint,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  locationText: {
    flex: 1,
    gap: 1,
  },
  locationButton: {
    minWidth: 72,
    paddingHorizontal: spacing.md,
  },
  locationResult: {
    paddingHorizontal: spacing.sm,
  },
  emergencyText: {
    flex: 1,
  },
  callButton: {
    minWidth: 72,
    paddingHorizontal: spacing.md,
  },
});
