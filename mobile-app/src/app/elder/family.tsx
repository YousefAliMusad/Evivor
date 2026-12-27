import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { PhoneNumber } from '@/components/PhoneNumber';
import { Screen } from '@/components/Screen';
import { InlineError, StateView } from '@/components/StateView';
import { getServices } from '@/services/registry';
import { colors, radius, spacing } from '@/theme';
import type { Caregiver } from '@/types/models';
import { friendlyError } from '@/utils/errors';

export default function ElderFamilyScreen() {
  const services = useMemo(() => getServices(), []);
  const [caregivers, setCaregivers] = useState<Caregiver[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCaregivers(await services.api.listMyCaregivers());
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      setLoading(false);
    }
  }, [services]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const call = (member: Caregiver) => {
    setActionError(null);
    void Linking.openURL(`tel:${member.phone}`).catch(() => {
      setActionError('مقدرناش نفتح تطبيق الاتصال على الموبايل ده.');
    });
  };

  const remove = async (member: Caregiver) => {
    setRemovingId(member.id);
    setActionError(null);
    try {
      await services.api.removeCaregiver(member.id);
      setCaregivers((current) =>
        (current ?? []).filter((item) => item.id !== member.id),
      );
      setConfirmingId(null);
      setNotice(`تم إزالة ${member.fullName}. ومبقاش عنده وصول لبياناتك.`);
    } catch (removeError) {
      setActionError(friendlyError(removeError));
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <Screen>
      <BackLink label="رجوع" onPress={() => router.back()} />

      <View style={styles.head}>
        <AppText variant="elderTitle">فريق الرعاية</AppText>
        <AppText tone="muted" variant="elderBody">
          الناس دول بيقدروا يشوفوا بياناتك ويتابعوا معاك.
        </AppText>
      </View>

      {notice ? (
        <View accessibilityRole="alert" style={styles.notice}>
          <Ionicons color={colors.success} name="checkmark-circle" size={20} />
          <AppText style={styles.noticeText} tone="success" variant="body">
            {notice}
          </AppText>
        </View>
      ) : null}
      {actionError ? <InlineError message={actionError} /> : null}
      {error ? <InlineError message={error} /> : null}

      {loading && !caregivers ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.teal} size="large" />
          <AppText tone="muted" variant="body">
            بنجيب فريق الرعاية...
          </AppText>
        </View>
      ) : caregivers && caregivers.length > 0 ? (
        <View style={styles.list}>
          {caregivers.map((member) => {
            const confirming = confirmingId === member.id;
            const removing = removingId === member.id;
            return (
              <View key={member.id} style={styles.card}>
                <View style={styles.memberRow}>
                  <Avatar name={member.fullName} size={52} />
                  <View style={styles.memberText}>
                    <AppText variant="elderBody">{member.fullName}</AppText>
                    {member.relationship ? (
                      <AppText tone="muted" variant="label">
                        {member.relationship}
                      </AppText>
                    ) : null}
                    <PhoneNumber phone={member.phone} variant="body" />
                  </View>
                  <Pressable
                    accessibilityLabel={`اتصل بـ ${member.fullName}`}
                    accessibilityRole="button"
                    onPress={() => call(member)}
                    style={({ pressed }) => [
                      styles.callButton,
                      pressed && styles.pressed,
                    ]}
                    testID={`call-caregiver-${member.id}`}
                  >
                    <Ionicons color={colors.deepTeal} name="call" size={24} />
                  </Pressable>
                </View>

                {confirming ? (
                  <View style={styles.confirm}>
                    <AppText variant="body">
                      {`متأكد إنك عايز تشيل ${member.fullName}؟ مش هيقدر يشوف بياناتك بعد كده.`}
                    </AppText>
                    <Button
                      label="أيوه، شيله"
                      loading={removing}
                      loadingLabel="بنشيله..."
                      onPress={() => void remove(member)}
                      testID={`confirm-remove-${member.id}`}
                      variant="danger"
                    />
                    <Button
                      disabled={removing}
                      label="لأ، سيبه"
                      onPress={() => setConfirmingId(null)}
                      variant="ghost"
                    />
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setConfirmingId(member.id);
                      setNotice(null);
                    }}
                    style={({ pressed }) => [
                      styles.removeLink,
                      pressed && styles.pressed,
                    ]}
                    testID={`remove-caregiver-${member.id}`}
                  >
                    <Ionicons
                      color={colors.critical}
                      name="person-remove-outline"
                      size={19}
                    />
                    <AppText tone="critical" variant="label">
                      شيله من فريق الرعاية
                    </AppText>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      ) : (
        <StateView
          action={
            <Button
              label="اعمل كود ربط"
              onPress={() => router.push('/elder/invite')}
              size="large"
            />
          }
          icon="people-outline"
          message="لو ابنك أو بنتك عايزين يتابعوا معاك، اعرض لهم كود الربط."
          title="مفيش حد في فريق الرعاية"
        />
      )}

      <Button
        icon="person-add-outline"
        label="ضيف فرد جديد"
        onPress={() => router.push('/elder/invite')}
        testID="add-elder-member"
        variant="secondary"
      />

      <AppText align="center" tone="subtle" variant="caption">
        لو شيلت حد من الفريق، الوصول لبياناتك بيقف على طول.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  loading: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.huge,
  },
  list: {
    gap: spacing.md,
  },
  card: {
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  memberText: {
    flex: 1,
    gap: 2,
  },
  callButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.mintFaint,
  },
  pressed: {
    opacity: 0.75,
  },
  confirm: {
    gap: spacing.sm,
    borderTopColor: colors.divider,
    borderTopWidth: 1,
    paddingTop: spacing.md,
  },
  removeLink: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.successSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noticeText: {
    flex: 1,
  },
});
