import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppHeader } from '@/components/AppHeader';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { CaregiverRow } from '@/components/CaregiverRow';
import { DemoNotice } from '@/components/DemoNotice';
import { InfoRow } from '@/components/InfoRow';
import { PhoneNumber } from '@/components/PhoneNumber';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/components/SectionHeader';
import { StatusPill } from '@/components/StatusPill';
import { getServices } from '@/services/registry';
import { useCareData } from '@/state/CareProvider';
import { useSession } from '@/state/SessionProvider';
import { colors, radius, spacing } from '@/theme';
import {
  formatDateOnly,
  formatRelativeTime,
  ltr,
  peopleCount,
} from '@/utils/format';
import { DEVICE_STATUS_LABEL, deviceTone } from '@/utils/labels';

export default function SettingsScreen() {
  const { account, signOut } = useSession();
  const { snapshot } = useCareData();
  const { profile, device, caregivers } = snapshot;
  const [pushRegistered, setPushRegistered] = useState<boolean | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getServices()
      .sessionStore.getPushToken()
      .then((token) => {
        if (!cancelled) {
          setPushRegistered(Boolean(token));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const deviceStatus = device ? device.status : 'not_registered';

  const logout = async () => {
    if (signingOut) {
      return;
    }
    setSigningOut(true);
    await signOut();
    router.replace('/welcome');
  };

  return (
    <Screen>
      <AppHeader demo={snapshot.isDemo} subtitle="حسابك واللي بتتابعه" title="الإعدادات" />

      <View style={styles.account}>
        <Avatar name={account?.fullName ?? ''} size={50} />
        <View style={styles.accountText}>
          <AppText tone="inverseMuted" variant="caption">
            داخل بحساب
          </AppText>
          <AppText tone="inverse" variant="heading">
            {account?.fullName}
          </AppText>
          {account?.phone ? (
            <PhoneNumber phone={account.phone} tone="mint" variant="caption" />
          ) : null}
        </View>
        <Ionicons color={colors.mint} name="shield-checkmark" size={22} />
      </View>

      <View style={styles.actionRow}>
        <Button
          icon="people-outline"
          label="تغيير الشخص"
          onPress={() => router.push('/caregiver/elders')}
          style={styles.actionButton}
          variant="secondary"
        />
        <Button
          icon="person-add-outline"
          label="إضافة شخص"
          onPress={() => router.push('/caregiver/add')}
          style={styles.actionButton}
          variant="secondary"
        />
      </View>

      {snapshot.isDemo ? (
        <DemoNotice text="بيانات الشخص والسوار هنا عيّنة تجريبية وقت ما مفيش سوار حقيقي مربوط بالحساب." />
      ) : null}

      <SectionHeader title="الشخص اللي بتتابعه" />
      <Card>
        <InfoRow first label="الاسم" value={profile.fullName} />
        <InfoRow
          label="السن"
          value={profile.age != null ? `${profile.age} سنة` : 'مش متسجل'}
        />
        <InfoRow
          label="تاريخ الميلاد"
          value={profile.dateOfBirth ? formatDateOnly(profile.dateOfBirth) : 'مش متسجل'}
        />
        <InfoRow label="فصيلة الدم" value={profile.bloodType ?? 'مش متسجلة'} />
        <InfoRow label="حساسية" multiline value={profile.allergies ?? 'مفيش'} />
        <InfoRow
          label="أمراض مزمنة"
          multiline
          value={profile.chronicConditions ?? 'مفيش'}
        />
        {profile.emergencyContact ? (
          <InfoRow
            label="في الطوارئ اتصل بـ"
            right={
              <View style={styles.emergencyValue}>
                <AppText variant="bodyStrong">
                  {profile.emergencyContact.name ?? 'شخص للطوارئ'}
                </AppText>
                {profile.emergencyContact.phone ? (
                  <PhoneNumber
                    phone={profile.emergencyContact.phone}
                    tone="muted"
                    variant="caption"
                  />
                ) : null}
              </View>
            }
          />
        ) : null}
      </Card>

      <SectionHeader
        right={
          <StatusPill
            label={DEVICE_STATUS_LABEL[deviceStatus]}
            tone={deviceTone(deviceStatus)}
          />
        }
        title="السوار"
      />
      <Card>
        {device ? (
          <>
            <InfoRow first label="السوار" value={device.displayName} />
            <InfoRow label="الموديل" value={device.model ?? 'مش متسجل'} />
            <InfoRow label="السيريال" value={ltr(device.serial)} />
            <InfoRow
              label="نسخة البرنامج"
              value={device.firmwareVersion ?? 'مش متسجلة'}
            />
            <InfoRow
              label="البطارية"
              value={
                device.batteryPercent != null ? `${device.batteryPercent}%` : 'مش متاحة'
              }
            />
            <InfoRow
              label="آخر مزامنة"
              value={device.lastSyncAt ? formatRelativeTime(device.lastSyncAt) : 'مفيش'}
            />
          </>
        ) : (
          <AppText tone="muted" variant="body">
            لسه مفيش سوار مربوط بالحساب ده.
          </AppText>
        )}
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
        {caregivers.map((caregiver, index) => (
          <CaregiverRow
            caregiver={caregiver}
            first={index === 0}
            key={caregiver.id}
            showPhone
          />
        ))}
      </Card>

      <SectionHeader title="الإشعارات" />
      <Card>
        <InfoRow
          label="إشعارات التنبيهات"
          right={
            pushRegistered === null ? (
              <AppText tone="subtle" variant="caption">
                بنتحقق...
              </AppText>
            ) : (
              <StatusPill
                label={pushRegistered ? 'مربوطة بالموبايل' : 'مقفولة'}
                tone={pushRegistered ? 'success' : 'neutral'}
              />
            )
          }
        />
        <AppText style={styles.pushNote} tone="muted" variant="caption">
          الإشعارات بتوضح نوع التنبيه واسم الشخص بس، من غير قراءات صحية على
          شاشة القفل. مش بنضمن إن كل إشعار يوصل، فدايمًا راجع تاب التنبيهات.
        </AppText>
      </Card>

      <SectionHeader title="عن EVIVor" />
      <Card>
        <InfoRow first label="إصدار التطبيق" value="1.0.0" />
        <View style={styles.safetyNote}>
          <Ionicons color={colors.teal} name="shield-checkmark-outline" size={18} />
          <AppText style={styles.safetyText} tone="teal" variant="caption">
            التطبيق ده مش جهاز طبي ومش بديل عن الطبيب. رصد السقوط بيحصل على
            السوار، والتطبيق بيعرض التنبيهات لفريق الرعاية.
          </AppText>
        </View>
      </Card>

      <Button
        icon="log-out-outline"
        label="تسجيل الخروج"
        loading={signingOut}
        loadingLabel="بنخرج..."
        onPress={() => {
          void logout();
        }}
        testID="logout-button"
        variant="danger"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.deepTeal,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  accountText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  actionButton: {
    flex: 1,
  },
  teamCard: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  emergencyValue: {
    alignItems: 'flex-end',
    gap: 2,
  },
  pushNote: {
    paddingTop: spacing.sm,
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  safetyNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.mintFaint,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  safetyText: {
    flex: 1,
  },
});
