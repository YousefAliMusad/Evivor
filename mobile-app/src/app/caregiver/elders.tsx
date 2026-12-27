import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { useElders } from '@/state/EldersProvider';
import { colors, radius, spacing } from '@/theme';
import { alertsCount, formatAge } from '@/utils/format';
import { DEVICE_STATUS_LABEL, deviceTone } from '@/utils/labels';

export default function EldersScreen() {
  const { elders, selectedId, select } = useElders();

  return (
    <Screen>
      <BackLink label="إغلاق" />
      <View style={styles.head}>
        <AppText variant="title">اللي بتتابعهم</AppText>
        <AppText tone="muted" variant="body">
          اختار الشخص اللي عايز تشوف بياناته، أو ضيف شخص جديد بكود الربط.
        </AppText>
      </View>

      <View style={styles.list}>
        {elders.map((elder) => {
          const isSelected = elder.id === selectedId;
          const age = formatAge(elder.age);
          const facts = [
            age,
            DEVICE_STATUS_LABEL[elder.deviceStatus],
            elder.activeAlertCount > 0
              ? `${alertsCount(elder.activeAlertCount)} محتاج متابعة`
              : null,
          ].filter(Boolean);

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              key={elder.id}
              onPress={() => {
                void select(elder.id).then(() => router.back());
              }}
              style={({ pressed }) => [
                styles.row,
                isSelected && styles.rowSelected,
                pressed && styles.rowPressed,
              ]}
              testID={`elder-option-${elder.id}`}
            >
              <Avatar name={elder.fullName} size={46} />
              <View style={styles.rowText}>
                <AppText variant="bodyStrong">{elder.fullName}</AppText>
                <AppText tone="muted" variant="caption">
                  {facts.join(' · ')}
                </AppText>
              </View>
              {elder.activeAlertCount > 0 ? (
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: deviceTone(elder.deviceStatus) === 'critical' ? colors.critical : colors.teal },
                  ]}
                />
              ) : null}
              <Ionicons
                color={isSelected ? colors.teal : colors.subtle}
                name={isSelected ? 'checkmark-circle' : 'chevron-forward'}
                size={20}
              />
            </Pressable>
          );
        })}
      </View>

      <Button
        icon="person-add-outline"
        label="إضافة شخص"
        onPress={() => router.push('/caregiver/add')}
        variant="secondary"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  list: {
    gap: spacing.sm,
  },
  row: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  rowSelected: {
    borderColor: colors.mint,
    backgroundColor: colors.mintFaint,
  },
  rowPressed: {
    opacity: 0.88,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
