import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { PhoneNumber } from '@/components/PhoneNumber';
import { Screen } from '@/components/Screen';
import { useSession } from '@/state/SessionProvider';
import { colors, radius, spacing } from '@/theme';
import { formatAge, formatDateOnly, ltr } from '@/utils/format';

export default function ElderProfileScreen() {
  const { account, elderProfile, signOut } = useSession();
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const logout = async () => {
    setSigningOut(true);
    try {
      await signOut();
      router.replace('/welcome');
    } finally {
      setSigningOut(false);
    }
  };

  const emergency = elderProfile?.emergencyContact ?? null;

  return (
    <Screen>
      <BackLink label="رجوع" onPress={() => router.back()} />

      <View style={styles.head}>
        <AppText variant="elderTitle">بياناتي</AppText>
        <AppText tone="muted" variant="elderBody">
          دي البيانات اللي فريق الرعاية بيشوفها عنك.
        </AppText>
      </View>

      <View style={styles.card}>
        <AppText tone="teal" variant="overline">
          الحساب
        </AppText>
        <Row label="الاسم" value={account?.fullName ?? null} />
        <Row label="الموبايل" phone={account?.phone ?? null} value={account?.phone ?? null} />
      </View>

      <View style={styles.card}>
        <AppText tone="teal" variant="overline">
          البيانات الصحية
        </AppText>
        <Row label="السن" value={formatAge(elderProfile?.age ?? null)} />
        <Row
          label="تاريخ الميلاد"
          value={
            elderProfile?.dateOfBirth
              ? ltr(formatDateOnly(elderProfile.dateOfBirth))
              : null
          }
        />
        <Row
          label="فصيلة الدم"
          value={elderProfile?.bloodType ? ltr(elderProfile.bloodType) : null}
        />
        <Row label="الحساسية" value={elderProfile?.allergies ?? null} />
        <Row label="الأمراض المزمنة" value={elderProfile?.chronicConditions ?? null} />
        <Row label="ملاحظات" value={elderProfile?.medicalNotes ?? null} />
      </View>

      <View style={styles.card}>
        <AppText tone="teal" variant="overline">
          في الطوارئ
        </AppText>
        <Row label="الاسم" value={emergency?.name ?? null} />
        <Row
          label="الموبايل"
          phone={emergency?.phone ?? null}
          value={emergency?.phone ?? null}
        />
      </View>

      {!elderProfile ? (
        <AppText align="center" tone="subtle" variant="caption">
          بيانات البروفايل لسه مش ظاهرة دلوقتي. جرّب تقفل التطبيق وتفتحه تاني.
        </AppText>
      ) : null}

      {confirmingLogout ? (
        <View style={styles.confirm}>
          <AppText variant="body">متأكد إنك عايز تسجّل خروج؟</AppText>
          <Button
            label="أيوه، سجّل خروج"
            loading={signingOut}
            loadingLabel="بنسجّل الخروج..."
            onPress={() => void logout()}
            testID="logout-confirm"
            variant="danger"
          />
          <Button
            disabled={signingOut}
            label="لأ، رجوع"
            onPress={() => setConfirmingLogout(false)}
            variant="ghost"
          />
        </View>
      ) : (
        <Button
          icon="log-out-outline"
          label="تسجيل الخروج"
          onPress={() => setConfirmingLogout(true)}
          testID="logout-button"
          variant="ghost"
        />
      )}
    </Screen>
  );
}

function Row({
  label,
  value,
  phone,
}: {
  label: string;
  value: string | null;
  phone?: string | null;
}) {
  const text = value && value.trim() ? value : null;
  return (
    <View style={styles.row}>
      <AppText tone="muted" variant="label">
        {label}
      </AppText>
      {phone ? (
        <PhoneNumber phone={phone} style={styles.value} variant="elderBody" />
      ) : (
        <AppText style={styles.value} variant="elderBody">
          {text ?? 'مش متسجل'}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  card: {
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg + 2,
  },
  row: {
    gap: 1,
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
  },
  value: {
    color: colors.ink,
  },
  confirm: {
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
});
