import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import { AppText } from '@/components/AppText';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { InlineError, InlineSuccess, StateView } from '@/components/StateView';
import { TextField } from '@/components/TextField';
import type { Overview } from '@/services/api/EvivorApi';
import {
  checkLocationPermission,
  openAppSettings,
  requestLocationPermission,
  type ForegroundPermission,
} from '@/services/location';
import {
  checkPermission as checkElderLocationPermission,
  isTracking,
  startTracking,
  stopTracking,
  type ElderLocationPermission,
} from '@/services/elderLocation';
import { getServices } from '@/services/registry';
import { useSession } from '@/state/SessionProvider';
import { colors, radius, spacing } from '@/theme';
import type { Alert, VitalReading } from '@/types/models';
import type { IoniconName } from '@/types/icons';
import { friendlyError } from '@/utils/errors';
import { isMeasuredTemperature } from '@/utils/vitals';
import {
  firstName,
  formatAlertTimestamp,
  formatRelativeTime,
  greetingFor,
  ltr,
  peopleCount,
} from '@/utils/format';
import { ALERT_META, DEVICE_STATUS_LABEL, directionalIcon } from '@/utils/labels';

type Safety = {
  icon: IoniconName;
  tone: 'success' | 'warning' | 'critical' | 'neutral';
  title: string;
  detail: string;
};

const SAFETY_STYLES: Record<Safety['tone'], { background: string; foreground: string }> = {
  success: { background: colors.successSoft, foreground: colors.success },
  warning: { background: colors.warningSoft, foreground: colors.warning },
  critical: { background: colors.criticalSoft, foreground: colors.critical },
  neutral: { background: colors.mintFaint, foreground: colors.teal },
};

export default function ElderHomeScreen() {
  const { width } = useWindowDimensions();
  const { account } = useSession();
  const { linked } = useLocalSearchParams<{ linked?: string }>();
  const services = useMemo(() => getServices(), []);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [activeAlert, setActiveAlert] = useState<Alert | null>(null);
  const [latestReading, setLatestReading] = useState<VitalReading | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locationPermission, setLocationPermission] =
    useState<ForegroundPermission | null>(null);
  const [elderLocationPermission, setElderLocationPermission] =
    useState<ElderLocationPermission | null>(null);
  const [locationTracking, setLocationTracking] = useState<boolean>(false);
  const [locationTrackingError, setLocationTrackingError] = useState<string | null>(null);
  const [deviceSerial, setDeviceSerial] = useState('');
  const [deviceApiKey, setDeviceApiKey] = useState('');
  const [pairing, setPairing] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextOverview, alerts] = await Promise.all([
        services.api.getOverview(),
        services.api.listAlerts(),
      ]);
      setOverview(nextOverview);
      setLatestReading(nextOverview.latestReading);
      setActiveAlert(alerts.find((alert) => alert.status === 'active') ?? null);
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      setLoading(false);
    }
  }, [services]);

  useFocusEffect(
    useCallback(() => {
      void load();
      // Checked on every visit so a grant made in system settings is reflected without asking again.
      void checkLocationPermission().then(setLocationPermission);
      void checkElderLocationPermission().then(setElderLocationPermission);
      void isTracking().then((active) => {
        setLocationTracking(active);
        if (active) {
          setLocationTrackingError(null);
        }
      });
    }, [load]),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      void load();
    }, 4000);
    return () => clearInterval(timer);
  }, [load]);

  const enableLocation = async () => {
    if (locationPermission === 'denied') {
      openAppSettings();
      return;
    }
    const next = await requestLocationPermission();
    setLocationPermission(next);
    if (next !== 'granted') {
      openAppSettings();
    }
  };

  const enableElderLocationTracking = async () => {
    if (elderLocationPermission === 'denied') {
      openAppSettings();
      return;
    }
    const started = await startTracking();
    if (!started) {
      setLocationTrackingError(
        'تعذر بدء تتبع الموقع. تحقق من صلاحية الموقع وتشغيل GPS، ثم حاول مرة أخرى.',
      );
      openAppSettings();
      return;
    }
    setLocationTrackingError(null);
    setElderLocationPermission('granted');
    setLocationTracking(true);
  };

  const disableElderLocationTracking = async () => {
    await stopTracking();
    setLocationTracking(false);
    setLocationTrackingError(null);
    setElderLocationPermission('undetermined');
  };

  const claimDevice = async () => {
    if (!deviceSerial.trim() || !deviceApiKey.trim()) {
      setPairingError('Enter the vest serial number and device API key.');
      return;
    }

    setPairing(true);
    setPairingError(null);
    try {
      await services.api.claimElderDevice(deviceSerial.trim(), deviceApiKey.trim());
      setDeviceApiKey('');
      await load();
    } catch (pairError) {
      setPairingError(friendlyError(pairError));
    } finally {
      setPairing(false);
    }
  };

  const safety = safetyFor(overview, activeAlert);
  const safetyStyle = SAFETY_STYLES[safety.tone];
  const caregiverCount = overview ? overview.caregivers.length : null;

  return (
    <Screen>
      <View style={styles.brandRow}>
        <BrandMark size={26} />
        <AppText tone="teal" variant="label">
          EVIVor
        </AppText>
        <View style={styles.brandSpacer} />
        <AppText tone="subtle" variant="caption">
          {greetingFor()}
        </AppText>
      </View>

      <View style={styles.head}>
        <AppText variant="elderTitle">
          {account ? `إزيك يا ${firstName(account.fullName)}` : 'إزيك'}
        </AppText>
        <AppText tone="muted" variant="elderBody">
          دي شاشتك، وكل حاجة بسيطة هنا.
        </AppText>
      </View>

      {!loading && overview && !overview.device ? (
        <View style={styles.pairingCard} testID="elder-device-pairing">
          <View style={styles.pairingHeader}>
            <View style={styles.pairingIcon}>
              <Ionicons color={colors.teal} name="watch-outline" size={24} />
            </View>
            <AppText style={styles.pairingTitle} variant="heading">
              Connect Your EVIVor Vest
            </AppText>
          </View>
          <AppText tone="muted" variant="body">
            These credentials authenticate the actual wearable and associate it
            with your Elder account.
          </AppText>
          {pairingError ? <InlineError message={pairingError} /> : null}
          <TextField
            label="Vest Serial Number"
            value={deviceSerial}
            onChangeText={setDeviceSerial}
            placeholder="EVV-DEMO-01"
            ltr
            testID="elder-device-serial"
          />
          <TextField
            label="Device API Key"
            value={deviceApiKey}
            onChangeText={setDeviceApiKey}
            placeholder="Device API key"
            secure
            ltr
            autoComplete="off"
            textContentType="none"
            testID="elder-device-api-key"
          />
          <Button
            label="Pair Vest"
            loadingLabel="Connecting vest..."
            loading={pairing}
            onPress={() => void claimDevice()}
            disabled={pairing || !deviceSerial.trim() || !deviceApiKey.trim()}
            testID="elder-device-pair"
          />
        </View>
      ) : null}

      {linked === '1' ? (
        <View testID="invite-linked-notice">
          <InlineSuccess message="تم ربط فرد جديد بفريق الرعاية بنجاح." />
        </View>
      ) : null}

      {loading && !overview ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.teal} size="large" />
          <AppText tone="muted" variant="body">
            بنجيب بياناتك...
          </AppText>
        </View>
      ) : error && !overview ? (
        <StateView
          action={
            <Button
              label="جرّب تاني"
              onPress={() => {
                setLoading(true);
                void load();
              }}
            />
          }
          icon="cloud-offline-outline"
          message="اتأكد إن الإنترنت شغال وجرّب تاني."
          title="مش قادرين نجيب بياناتك"
          tone="critical"
        />
      ) : (
        <>
          {error ? <InlineError message={error} /> : null}

          <View style={styles.vitalsSection} testID="elder-vital-signs">
            <AppText variant="bodyStrong">العلامات الحيوية</AppText>
            <View
              style={[
                styles.vitalGrid,
                width >= 600 && styles.vitalGridWide,
              ]}
              testID="elder-vital-grid"
            >
              <VitalSignCard
                icon="thermometer"
                label="درجة حرارة المستشعر الخام"
                reading={latestReading?.bodyTemperatureC}
                unit="°C"
                wide={width >= 600}
                rawLabel="قراءة خام — غير معتمدة سريريًا"
                referenceTime={overview?.serverTime}
                timestamp={latestReading?.recordedAt}
                testID="elder-temperature"
              />
              <VitalSignCard
                icon="heart"
                label="معدل ضربات القلب"
                reading={latestReading?.heartRateBpm}
                unit="BPM"
                wide={width >= 600}
                referenceTime={overview?.serverTime}
                timestamp={latestReading?.recordedAt}
                testID="elder-heart-rate"
              />
              <VitalSignCard
                icon="water"
                label="تشبع الأكسجين (SpO2)"
                reading={latestReading?.spo2Percent}
                unit="%"
                wide={width >= 600}
                referenceTime={overview?.serverTime}
                timestamp={latestReading?.recordedAt}
                testID="elder-spo2"
              />
            </View>
            {latestReading ? (
              <AppText tone="subtle" variant="caption">
                آخر تحديث للقراءات: {formatAlertTimestamp(latestReading.recordedAt)}
              </AppText>
            ) : null}
          </View>

          <View
            accessible
            accessibilityLabel={`${safety.title}. ${safety.detail}`}
            style={[styles.safety, { backgroundColor: safetyStyle.background }]}
          >
            <View style={[styles.safetyIcon, { borderColor: safetyStyle.foreground }]}>
              <Ionicons color={safetyStyle.foreground} name={safety.icon} size={34} />
            </View>
            <View style={styles.safetyText}>
              <AppText style={{ color: safetyStyle.foreground }} variant="elderTitle">
                {safety.title}
              </AppText>
              <AppText variant="elderBody">{safety.detail}</AppText>
            </View>
          </View>

          <Pressable
            accessibilityHint="هيوديك لشاشة تأكيد قبل ما يتبعت أي تنبيه"
            accessibilityLabel="طلب مساعدة"
            accessibilityRole="button"
            onPress={() => router.push('/elder/help')}
            style={({ pressed }) => [styles.sos, pressed && styles.sosPressed]}
            testID="elder-sos"
          >
            <Ionicons color={colors.white} name="hand-left" size={36} />
            <AppText style={styles.sosLabel} variant="elderDisplay">
              طلب مساعدة
            </AppText>
            <AppText style={styles.sosHint} variant="label">
              هيبعت تنبيه لفريق الرعاية على طول
            </AppText>
          </Pressable>

          {overview?.device ? (
            <View style={styles.deviceCard} testID="elder-device-status">
              <Ionicons color={colors.teal} name="watch-outline" size={24} />
              <View style={styles.deviceText}>
                <AppText variant="bodyStrong">
                  {`السوار: ${overview.device.serial} · ${DEVICE_STATUS_LABEL[overview.device.status]}`}
                </AppText>
                {overview.device.lastSyncAt ? (
                  <AppText tone="muted" variant="caption">
                    {`آخر نبضة ناجحة: ${formatAlertTimestamp(overview.device.lastSyncAt)}`}
                  </AppText>
                ) : (
                  <AppText tone="muted" variant="caption">
                    مفيش نبضة ناجحة مسجلة لسه
                  </AppText>
                )}
                {overview.device.status === 'connected' && !overview.latestReading ? (
                  <AppText tone="muted" variant="caption">
                    السوار متصل، في انتظار قراءات حقيقية من الحساسات.
                  </AppText>
                ) : null}
                {overview.device.batteryPercent != null ? (
                  <AppText tone="muted" variant="caption">
                    {`البطارية ${ltr(`${overview.device.batteryPercent}%`)}`}
                  </AppText>
                ) : null}
              </View>
            </View>
          ) : null}

          {locationPermission === 'undetermined' ||
          locationPermission === 'denied' ? (
            <View style={styles.locationCard} testID="elder-location-card">
              <Ionicons color={colors.teal} name="location-outline" size={22} />
              <View style={styles.locationText}>
                <AppText variant="bodyStrong">
                  نبعت مكانك وقت طلب المساعدة
                </AppText>
                <AppText tone="muted" variant="caption">
                  لو احتجت مساعدة، نقدر نبعت أقرب موقع لفريق الرعاية. الموقع
                  مش بيتبعت غير وقت التنبيه.
                </AppText>
              </View>
              <Button
                label={locationPermission === 'denied' ? 'الإعدادات' : 'اسمح'}
                onPress={() => {
                  void enableLocation();
                }}
                size="regular"
                style={styles.locationButton}
                testID="elder-location-enable"
                variant="secondary"
              />
            </View>
          ) : null}

          {elderLocationPermission === 'undetermined' ||
          elderLocationPermission === 'denied' ||
          elderLocationPermission === 'unavailable' ? (
            <View style={styles.locationCard} testID="elder-background-location-card">
              <Ionicons color={colors.teal} name="location-outline" size={22} />
              <View style={styles.locationText}>
                <AppText variant="bodyStrong">
                  مشاركة الموقع في الخلفية للسقوط
                </AppText>
                <AppText tone="muted" variant="caption">
                  لو حصل سقوط محتمل، يبعث موقع تليفونك لفريق الرعاية حتى لو
                  الشاشة مطفية. بنستخدم تحديثات موفرة للبطارية، وأحيانًا قد
                  تتأخر حسب GPS والنظام.
                </AppText>
              </View>
              <Button
                label={
                  elderLocationPermission === 'denied'
                    ? 'الإعدادات'
                    : elderLocationPermission === 'unavailable'
                      ? 'حاول مرة أخرى'
                      : 'اسمح الموقع في الخلفية'
                }
                onPress={() => {
                  void enableElderLocationTracking();
                }}
                size="regular"
                style={styles.locationButton}
                testID="elder-background-location-enable"
                variant="secondary"
              />
            </View>
          ) : locationTracking ? (
            <View style={styles.locationCard} testID="elder-background-location-active">
              <Ionicons color={colors.success} name="location" size={22} />
              <View style={styles.locationText}>
                <AppText variant="bodyStrong">
                  الموقع في الخلفية شغال
                </AppText>
                <AppText tone="muted" variant="caption">
                  التحديث دوري وموفر للبطارية. لو الإنترنت فصل، هيظهر لفريق
                  الرعاية آخر موقع محفوظ أو Location unavailable. إيقاف التطبيق
                  بالقوة أو قيود النظام ممكن توقف التتبع.
                </AppText>
              </View>
              <Button
                label="إيقاف المشاركة"
                onPress={() => {
                  void disableElderLocationTracking();
                }}
                size="regular"
                style={styles.locationButton}
                testID="elder-background-location-disable"
                variant="secondary"
              />
            </View>
          ) : null}
          {locationTrackingError ? (
            <InlineError message={locationTrackingError} />
          ) : null}

          <View style={styles.links}>
            <ElderLink
              caption={
                caregiverCount === null
                  ? 'بيانات فريق الرعاية'
                  : caregiverCount === 0
                    ? 'مفيش حد لسه'
                    : peopleCount(caregiverCount)
              }
              icon="people-outline"
              onPress={() => router.push('/elder/family')}
              testID="elder-family-link"
              title="فريق الرعاية"
            />
            <ElderLink
              caption="اعرض كود لابنك أو بنتك"
              icon="qr-code-outline"
              onPress={() => router.push('/elder/invite')}
              testID="elder-invite-link"
              title="ربط أحد أفراد العيلة"
            />
            <ElderLink
              caption="زي ما اتسجلت مع فريق الرعاية"
              icon="person-outline"
              onPress={() => router.push('/elder/profile')}
              testID="elder-profile-link"
              title="بياناتي"
            />
          </View>

          <Button
            label="تحديث"
            onPress={() => {
              void load();
            }}
            variant="ghost"
          />
        </>
      )}
    </Screen>
  );
}

function safetyFor(overview: Overview | null, alert: Alert | null): Safety {
  if (alert) {
    return {
      icon: 'alert-circle',
      tone: 'critical',
      title: 'في تنبيه محتاج متابعة',
      detail: `${ALERT_META[alert.type].label} · ${formatAlertTimestamp(alert.createdAt)}. فريق الرعاية اتبعتلهم تنبيه.`,
    };
  }
  if (overview && overview.activeAlertCount > 0) {
    return {
      icon: 'alert-circle',
      tone: 'critical',
      title: 'في تنبيه محتاج متابعة',
      detail: 'فريق الرعاية اتبعتلهم تنبيه، وهما بيتابعوا معاك.',
    };
  }
  const status = overview?.device ? overview.device.status : 'not_registered';
  if (status === 'connected') {
    return {
      icon: 'shield-checkmark',
      tone: 'success',
      title: 'إنت في أمان',
      detail: 'السوار متصل وفريق الرعاية بيتابعوا معاك.',
    };
  }
  if (status === 'disconnected') {
    return {
      icon: 'cloud-offline',
      tone: 'warning',
      title: 'السوار مش متصل',
      detail: 'اتأكد إن السوار شغال وجنبك، واشحنه لو محتاج.',
    };
  }
  if (status === 'unknown') {
    return {
      icon: 'time-outline',
      tone: 'neutral',
      title: 'بنستنى إشارة السوار',
      detail: 'أول ما السوار يبعت إشارة، هنعرفك إنه متصل.',
    };
  }
  return {
    icon: 'watch-outline',
    tone: 'neutral',
    title: 'مفيش سوار متسجل',
    detail: 'لو السوار لسه ماوصلش، فريق الرعاية هيساعدك في ربطه.',
  };
}

interface ElderLinkProps {
  title: string;
  caption: string;
  icon: IoniconName;
  onPress: () => void;
  testID?: string;
}

interface VitalSignCardProps {
  icon: IoniconName;
  label: string;
  reading: number | null | undefined;
  unit: string;
  wide: boolean;
  referenceTime?: string;
  rawLabel?: string;
  timestamp?: string;
  testID: string;
}

function VitalSignCard({
  icon,
  label,
  reading,
  unit,
  wide,
  referenceTime,
  rawLabel,
  timestamp,
  testID,
}: VitalSignCardProps) {
  const displayValue =
    unit === '°C'
      ? isMeasuredTemperature(reading)
        ? reading.toFixed(2)
        : null
      : typeof reading === 'number' &&
          Number.isFinite(reading) &&
          reading > 0
        ? String(reading)
        : null;
  const available = displayValue !== null;
  const timestampMs = timestamp ? new Date(timestamp).getTime() : Number.NaN;
  const referenceTimeMs = referenceTime
    ? new Date(referenceTime).getTime()
    : Number.NaN;
  const validTimestamp =
    typeof timestamp === 'string' && Number.isFinite(timestampMs);
  const canAssessStaleness =
    validTimestamp && Number.isFinite(referenceTimeMs);
  const stale =
    canAssessStaleness && referenceTimeMs - timestampMs > 5 * 60 * 1000;
  return (
    <View
      style={[styles.vitalCard, wide && styles.vitalGridWideCard]}
      testID={testID}
    >
      <View style={styles.vitalCardHead}>
        <Ionicons color={colors.teal} name={icon} size={20} />
        <AppText style={styles.vitalLabel} tone="muted" variant="label">
          {label}
        </AppText>
      </View>
      <View style={styles.vitalValueRow}>
        <AppText
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          numberOfLines={1}
          style={styles.vitalValue}
          variant="elderTitle"
        >
          {displayValue ?? 'غير متاح'}
        </AppText>
        {available ? (
          <AppText style={styles.vitalUnit} tone="muted" variant="bodyStrong">
            {unit}
          </AppText>
        ) : null}
      </View>
      {rawLabel && available ? (
        <AppText tone="subtle" variant="caption">
          {rawLabel}
        </AppText>
      ) : null}
      {validTimestamp ? (
        <AppText tone="subtle" variant="caption">
          {canAssessStaleness ? (stale ? 'قديم' : 'متاح') : 'الوقت غير معروف'} ·{' '}
          {canAssessStaleness
            ? formatRelativeTime(timestamp, new Date(referenceTimeMs))
            : formatAlertTimestamp(timestamp)}
        </AppText>
      ) : (
        <AppText tone="subtle" variant="caption">
          {available ? 'وقت القراءة غير متاح' : 'في انتظار الحساس'}
        </AppText>
      )}
    </View>
  );
}

function ElderLink({ title, caption, icon, onPress, testID }: ElderLinkProps) {
  return (
    <Pressable
      accessibilityLabel={`${title}. ${caption}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
      testID={testID}
    >
      <View style={styles.linkIcon}>
        <Ionicons color={colors.mint} name={icon} size={26} />
      </View>
      <View style={styles.linkText}>
        <AppText variant="elderBody">{title}</AppText>
        <AppText tone="muted" variant="label">
          {caption}
        </AppText>
      </View>
      <Ionicons
        color={colors.subtle}
        name={directionalIcon('forward', 'chevron')}
        size={24}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  brandSpacer: {
    flex: 1,
  },
  head: {
    gap: spacing.xs,
  },
  loading: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.huge,
  },
  safety: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.xl,
    padding: spacing.lg + 2,
  },
  safetyIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyText: {
    flex: 1,
    gap: 2,
  },
  sos: {
    minHeight: 132,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.critical,
    borderRadius: radius.xxl,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  sosPressed: {
    backgroundColor: colors.criticalDeep,
  },
  sosLabel: {
    color: colors.white,
  },
  sosHint: {
    color: 'rgba(255, 255, 255, 0.85)',
  },
  deviceCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.mintFaint,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  deviceText: {
    flex: 1,
    gap: spacing.xs,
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
  vitalsSection: {
    gap: spacing.sm,
  },
  vitalGrid: {
    flexDirection: 'column',
    gap: spacing.md,
  },
  vitalGridWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  vitalCard: {
    width: '100%',
    minHeight: 148,
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  vitalGridWideCard: {
    width: '48%',
  },
  vitalLabel: {
    flexShrink: 1,
  },
  vitalValueRow: {
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  vitalValue: {
    flexShrink: 1,
    writingDirection: 'ltr',
    textAlign: 'left',
    fontVariant: ['tabular-nums'],
  },
  vitalUnit: {
    flexShrink: 0,
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  vitalCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pairingCard: {
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  pairingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  pairingIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.mintFaint,
  },
  pairingTitle: {
    flex: 1,
    color: colors.deepTeal,
  },
  links: {
    gap: spacing.sm,
  },
  link: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.sm,
  },
  linkPressed: {
    backgroundColor: colors.mintFaint,
  },
  linkIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.deepTeal,
  },
  linkText: {
    flex: 1,
    gap: 1,
  },
});
