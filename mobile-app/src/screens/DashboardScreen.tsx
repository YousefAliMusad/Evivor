import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { CaregiverRow } from '@/components/CaregiverRow';
import { DemoBadge } from '@/components/DemoBadge';
import { DemoNotice } from '@/components/DemoNotice';
import { InfoRow } from '@/components/InfoRow';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { VitalTile } from '@/components/VitalTile';
import { useCareData } from '@/state/CareProvider';
import { useElders } from '@/state/EldersProvider';
import { useSession } from '@/state/SessionProvider';
import { colors, radius, spacing } from '@/theme';
import {
  alertsCount,
  firstName,
  formatAge,
  formatRelativeTime,
  greetingFor,
  peopleCount,
} from '@/utils/format';
import {
  ALERT_META,
  describeAlert,
  DEVICE_STATUS_LABEL,
} from '@/utils/labels';
import { isMeasuredTemperature, isMeasuredVital } from '@/utils/vitals';

export default function DashboardScreen() {
  const { account } = useSession();
  const { selected } = useElders();
  const { snapshot, latestReading, activeAlerts, refresh } = useCareData();
  const { profile, device, caregivers } = snapshot;
  const primaryAlert = activeAlerts[0] ?? null;
  const alertMeta = primaryAlert ? ALERT_META[primaryAlert.type] : null;
  const age = formatAge(profile.age ?? selected?.age ?? null);
  const deviceStatus = device ? device.status : 'not_registered';
  const heartRate = latestReading?.heartRateBpm ?? null;
  const spo2 = latestReading?.spo2Percent ?? null;
  const temperature = latestReading?.bodyTemperatureC ?? null;
  const hasMeasuredVital =
    isMeasuredVital(heartRate) ||
    isMeasuredVital(spo2) ||
    isMeasuredTemperature(temperature);
  const displayedReading = hasMeasuredVital ? latestReading : null;
  const demoReadingNote =
    displayedReading?.source === 'demo' ? ' قراءة تجريبية.' : '';
  const emptyVitalsMessage =
    deviceStatus === 'connected'
      ? 'السوار متصل، في انتظار قراءات حقيقية من الحساسات.'
      : deviceStatus === 'disconnected'
        ? 'السوار مش متصل دلوقتي، وأول ما يرجع يبعت قراءة حقيقية هتظهر هنا.'
        : 'أول ما السوار يبعت قراءة حقيقية هتظهر هنا.';

  const facts = [
    age,
    profile.bloodType ? `فصيلة ${profile.bloodType}` : null,
    peopleCount(caregivers.length),
  ].filter(Boolean);

  return (
    <Screen padded={false}>
      <View style={styles.band}>
        <View style={styles.brandRow}>
          <BrandMark inverse size={24} />
          <AppText style={styles.brand} tone="mint" variant="bodyStrong">
            EVIVor
          </AppText>
          <View style={styles.spacer} />
          {snapshot.isDemo ? <DemoBadge /> : null}
        </View>

        <AppText tone="inverseMuted" variant="caption">
          {`${greetingFor()} يا ${firstName(account?.fullName ?? '')}`}
        </AppText>

        <Pressable
          accessibilityHint="تغيير الشخص اللي بتتابعه"
          accessibilityRole="button"
          accessibilityLabel={`${profile.fullName}، ${facts.join('، ')}`}
          onPress={() => router.push('/caregiver/elders')}
          style={({ pressed }) => [styles.switcher, pressed && styles.pressed]}
          testID="elder-switcher"
        >
          <Avatar name={profile.fullName} size={48} />
          <View style={styles.switcherText}>
            <AppText numberOfLines={1} tone="inverse" variant="title">
              {profile.fullName}
            </AppText>
            <AppText tone="inverseMuted" variant="caption">
              {facts.join(' · ')}
            </AppText>
          </View>
          <View style={styles.switcherChevron}>
            <Ionicons color={colors.mint} name="chevron-down" size={18} />
          </View>
        </Pressable>

        <View style={styles.deviceStrip}>
          <Ionicons color={colors.mint} name="watch-outline" size={18} />
          <View style={styles.deviceTextWrap}>
            <AppText
              testID="device-status-label"
              tone="inverse"
              variant="bodyStrong"
            >
              {DEVICE_STATUS_LABEL[deviceStatus]}
            </AppText>
            <AppText tone="inverseMuted" variant="caption">
              {device
                ? `${device.displayName}${
                    device.lastSyncAt
                      ? ` · ${formatRelativeTime(device.lastSyncAt)}`
                      : ''
                  }`
                : 'لسه مفيش سوار مربوط بالحساب'}
            </AppText>
          </View>
          {device?.batteryPercent != null ? (
            <View style={styles.battery}>
              <Ionicons
                color={
                  device.batteryPercent > 25 ? colors.mint : colors.critical
                }
                name="battery-half-outline"
                size={16}
              />
              <AppText tone="inverseMuted" variant="caption">
                {`${device.batteryPercent}%`}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.body}>
        {snapshot.isDemo ? <DemoNotice /> : null}

        {primaryAlert && alertMeta ? (
          <Card style={styles.alertCard} tone="surface">
            <View style={styles.alertTop}>
              <View style={styles.alertIcon}>
                <Ionicons color={colors.critical} name={alertMeta.icon} size={22} />
              </View>
              <View style={styles.alertText}>
                <AppText variant="heading">
                  {alertsCount(activeAlerts.length)} محتاجين متابعة
                </AppText>
                <AppText tone="muted" variant="caption">
                  {`${alertMeta.label} · ${formatRelativeTime(primaryAlert.createdAt)}`}
                </AppText>
              </View>
            </View>
            <AppText tone="muted" variant="body">
              {describeAlert(primaryAlert)}
            </AppText>
            <Button
              accessibilityHint="يفتح قائمة التنبيهات"
              label="راجع التنبيه"
              onPress={() => router.navigate('/caregiver/alerts')}
              variant="secondary"
            />
          </Card>
        ) : (
          <View style={styles.clearStrip}>
            <Ionicons color={colors.success} name="shield-checkmark" size={22} />
            <View style={styles.clearText}>
              <AppText tone="success" variant="bodyStrong">
                كل حاجة تمام
              </AppText>
              <AppText tone="muted" variant="caption">
                مفيش تنبيهات محتاجة متابعة دلوقتي.
              </AppText>
            </View>
          </View>
        )}

        <SectionHeader
          caption={
            displayedReading
              ? `آخر قراءة ${formatRelativeTime(displayedReading.recordedAt)}`
              : 'لسه مفيش قراءات متسجلة'
          }
          title="آخر القياسات"
        />

        {displayedReading ? (
          <>
          <Card flat style={styles.vitalsCard}>
            <VitalTile
              accessibilityLabel={`النبض ${isMeasuredVital(heartRate) ? heartRate : 'غير متاح'}.${demoReadingNote}`}
              icon="heart"
              label="النبض"
              unit="نبضة/د"
              value={isMeasuredVital(heartRate) ? String(heartRate) : '—'}
            />
            <VitalTile
              accessibilityLabel={`نسبة الأكسجين ${isMeasuredVital(spo2) ? spo2 : 'غير متاح'} في المية.${demoReadingNote}`}
              icon="water"
              label="الأكسجين"
              unit="%"
              value={isMeasuredVital(spo2) ? String(spo2) : '—'}
            />
            <VitalTile
              accessibilityLabel={`حرارة المستشعر الخام ${isMeasuredTemperature(temperature) ? temperature.toFixed(2) : 'غير متاح'} درجة مئوية.${demoReadingNote}`}
              icon="thermometer"
              label="الحرارة"
              last
              unit="°م"
              value={
                isMeasuredTemperature(temperature) ? temperature.toFixed(2) : '—'
              }
            />
          </Card>
          {displayedReading.source === 'device' ? (
            <AppText align="center" tone="subtle" variant="caption">
              قراءات خام من الحساسات — غير سريرية ومش للتشخيص
            </AppText>
          ) : null}
          </>
        ) : (
          <Card tone="mint" style={styles.emptyVitals}>
            <Ionicons color={colors.teal} name="hourglass-outline" size={24} />
            <AppText
              align="center"
              testID="waiting-for-readings"
              variant="bodyStrong"
            >
              مستنيين قراءات حقيقية من السوار
            </AppText>
            <AppText align="center" tone="muted" variant="body">
              {emptyVitalsMessage}
            </AppText>
          </Card>
        )}

        <SectionHeader
          caption="اللي أي حد في فريق الرعاية محتاج يعرفه"
          title="معلومات مهمة"
        />
        <Card>
          <InfoRow first label="فصيلة الدم" value={profile.bloodType ?? 'مش متسجلة'} />
          <InfoRow
            label="حساسية"
            multiline
            value={profile.allergies ?? 'مفيش حساسية متسجلة'}
          />
          <InfoRow
            label="أمراض مزمنة"
            multiline
            value={profile.chronicConditions ?? 'مفيش أمراض مزمنة متسجلة'}
          />
          <InfoRow
            label="ملاحظات"
            multiline
            value={profile.medicalNotes ?? 'مفيش ملاحظات'}
          />
          {profile.emergencyContact ? (
            <InfoRow
              label="في الطوارئ اتصل بـ"
              value={profile.emergencyContact.name ?? 'شخص للطوارئ'}
            />
          ) : null}
        </Card>

        <SectionHeader
          right={
            <AppText tone="subtle" variant="caption">
              {peopleCount(caregivers.length)}
            </AppText>
          }
          title="فريق الرعاية"
        />
        <Card style={styles.teamCard}>
          {caregivers.length > 0 ? (
            caregivers.map((caregiver, index) => (
              <CaregiverRow
                caregiver={caregiver}
                first={index === 0}
                key={caregiver.id}
                showPhone={false}
              />
            ))
          ) : (
            <AppText tone="muted" variant="body">
              مفيش حد في فريق الرعاية غيرك.
            </AppText>
          )}
        </Card>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void refresh();
          }}
          style={styles.refresh}
        >
          <Ionicons color={colors.teal} name="refresh" size={16} />
          <AppText tone="teal" variant="caption">
            تحديث البيانات
          </AppText>
        </Pressable>

        <AppText align="center" style={styles.footnote} tone="subtle" variant="caption">
          رصد السقوط بيحصل على السوار نفسه. التطبيق بيستقبل التنبيه ويعرضه
          لفريق الرعاية، وهو مش جهاز طبي ومش بديل عن الطبيب.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  band: {
    backgroundColor: colors.deepTeal,
    borderBottomLeftRadius: radius.xxl,
    borderBottomRightRadius: radius.xxl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  brand: {
    color: colors.mint,
  },
  spacer: {
    flex: 1,
  },
  switcher: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: colors.onDeepLine,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  pressed: {
    opacity: 0.85,
  },
  switcherText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  switcherChevron: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(159, 227, 203, 0.12)',
  },
  deviceStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  deviceTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  battery: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  body: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  alertCard: {
    gap: spacing.md,
    borderStartColor: colors.critical,
    borderStartWidth: 4,
  },
  alertTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  alertIcon: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.criticalSoft,
  },
  alertText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  clearStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.successSoft,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  clearText: {
    flex: 1,
    gap: 1,
  },
  vitalsCard: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  emptyVitals: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  teamCard: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  refresh: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  footnote: {
    paddingHorizontal: spacing.md,
  },
});
