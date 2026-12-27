import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { openInMaps } from '@/services/location';
import { colors, radius, spacing } from '@/theme';
import type { Alert } from '@/types/models';
import { formatAlertTimestamp, ltr } from '@/utils/format';
import { ALERT_META, describeAlert } from '@/utils/labels';
import { AppText } from './AppText';
import { StatusPill } from './StatusPill';

const ICON_TONES = {
  critical: { background: colors.criticalSoft, foreground: colors.critical },
  warning: { background: colors.warningSoft, foreground: colors.warning },
  neutral: { background: colors.neutralSoft, foreground: colors.muted },
} as const;

function formatLocationAge(ageSeconds: number | null | undefined): string | null {
  if (ageSeconds == null || ageSeconds < 0) {
    return null;
  }
  if (ageSeconds < 60) {
    return 'اتسجل من أقل من دقيقة';
  }
  const minutes = Math.floor(ageSeconds / 60);
  if (minutes < 60) {
    return `اتسجل من ${minutes} دقيقة`;
  }
  const hours = Math.floor(minutes / 60);
  return `اتسجل من ${hours} ساعة`;
}

interface AlertCardProps {
  alert: Alert;
  acknowledgedByName?: string | null;
  isAcknowledging?: boolean;
  onAcknowledge?: (alertId: string) => void;
  last?: boolean;
  highlighted?: boolean;
}

export function AlertCard({
  alert,
  acknowledgedByName,
  isAcknowledging = false,
  onAcknowledge,
  last = false,
  highlighted = false,
}: AlertCardProps) {
  const meta = ALERT_META[alert.type];
  const palette = ICON_TONES[meta.tone];
  const isActive = alert.status === 'active';
  const location = alert.location ?? null;
  const locationStatus =
    location?.status ?? alert.locationStatus ?? 'unavailable';
  const isLastKnown =
    locationStatus === 'stale' || location?.isApproximate === true;

  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <View style={[styles.iconCircle, { backgroundColor: palette.background }]}>
          <Ionicons color={palette.foreground} name={meta.icon} size={20} />
        </View>
        {last ? null : <View style={styles.railLine} />}
      </View>

      <View
        style={[
          styles.content,
          !last && styles.contentSpaced,
          highlighted && styles.highlighted,
        ]}
        testID={highlighted ? 'highlighted-alert' : undefined}
      >
        <View style={styles.topRow}>
          <View style={styles.titleWrap}>
            <AppText variant="heading">{meta.label}</AppText>
            <AppText tone="subtle" variant="caption">
              {formatAlertTimestamp(alert.createdAt)}
            </AppText>
          </View>
          <StatusPill
            label={isActive ? 'محتاج متابعة' : 'تم الاطلاع'}
            tone={isActive ? 'critical' : 'success'}
          />
        </View>

        <AppText tone="muted" variant="body">
          {describeAlert(alert)}
        </AppText>

        {location ? (
          <View
            style={styles.locationBlock}
            testID={`alert-location-${alert.id}`}
          >
            <View style={styles.locationHead}>
              <Ionicons color={colors.teal} name="location" size={17} />
              <AppText variant="bodyStrong">
                {isLastKnown
                  ? 'آخر موقع معروف وقت التنبيه'
                  : 'أحدث موقع متاح وقت التنبيه'}
              </AppText>
            </View>
            <AppText style={styles.coords} variant="caption">
              {ltr(
                `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`,
              )}
            </AppText>
            <AppText tone="muted" variant="caption">
              {[
                isLastKnown ? 'موقع قديم أو تقريبي' : null,
                location.accuracyM != null
                  ? `دقة الموقع حوالي ${Math.round(location.accuracyM)} متر`
                  : 'دقة الموقع مش معروفة',
                formatLocationAge(
                  location.ageSeconds ?? alert.locationAgeSeconds,
                ),
                location.capturedAt
                  ? `اتسجل ${formatAlertTimestamp(location.capturedAt)}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </AppText>
            <Pressable
              accessibilityHint="يفتح الإحداثيات في تطبيق الخرائط"
              accessibilityRole="link"
              onPress={() => openInMaps(location.latitude, location.longitude)}
              style={({ pressed }) => [
                styles.mapButton,
                pressed && styles.pressed,
              ]}
              testID={`open-location-${alert.id}`}
            >
              <Ionicons color={colors.deepTeal} name="map-outline" size={18} />
              <AppText tone="teal" variant="label">
                افتح الموقع في الخرائط
              </AppText>
            </Pressable>
          </View>
        ) : (alert.type === 'SOS' || alert.type === 'FALL') ? (
          <AppText
            testID={`alert-location-missing-${alert.id}`}
            tone="subtle"
            variant="caption"
          >
            Location unavailable
          </AppText>
        ) : null}

        {isActive && onAcknowledge ? (
          <View style={styles.actionBlock}>
            <Pressable
              accessibilityHint="يسجل إن حد من فريق الرعاية شاف التنبيه"
              accessibilityRole="button"
              accessibilityState={{ busy: isAcknowledging }}
              disabled={isAcknowledging}
              onPress={() => onAcknowledge(alert.id)}
              style={({ pressed }) => [
                styles.ackButton,
                pressed && styles.pressed,
                isAcknowledging && styles.disabled,
              ]}
              testID={`acknowledge-${alert.id}`}
            >
              {isAcknowledging ? (
                <ActivityIndicator color={colors.deepTeal} size="small" />
              ) : (
                <Ionicons
                  color={colors.deepTeal}
                  name="checkmark-circle-outline"
                  size={19}
                />
              )}
              <AppText tone="teal" variant="bodyStrong">
                {isAcknowledging ? 'بنسجّل الاطلاع...' : 'تأكيد الاطلاع'}
              </AppText>
            </Pressable>
            <AppText tone="subtle" variant="caption">
              تأكيد الاطلاع معناه إن حد شاف التنبيه، مش إن الحالة اتحلت.
            </AppText>
          </View>
        ) : !isActive ? (
          <View style={styles.ackRow}>
            <Ionicons color={colors.success} name="checkmark-circle" size={17} />
            <AppText style={styles.ackText} tone="success" variant="caption">
              {acknowledgedByName
                ? `اتشاف بواسطة ${acknowledgedByName}`
                : 'حد من فريق الرعاية شاف التنبيه'}
              {alert.acknowledgement
                ? ` · ${formatAlertTimestamp(alert.acknowledgement.acknowledgedAt)}`
                : ''}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  rail: {
    width: 44,
    alignItems: 'center',
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railLine: {
    flex: 1,
    width: 2,
    marginVertical: 6,
    borderRadius: 1,
    backgroundColor: colors.divider,
  },
  content: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  contentSpaced: {
    marginBottom: spacing.md,
  },
  highlighted: {
    borderColor: colors.tealSoft,
    borderWidth: 2,
    backgroundColor: colors.mintFaint,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  actionBlock: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  ackButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderColor: '#CFE7DB',
    borderWidth: 1,
    backgroundColor: colors.mintFaint,
    paddingHorizontal: spacing.md,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.6,
  },
  ackRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm + 2,
  },
  ackText: {
    flex: 1,
  },
  locationBlock: {
    gap: spacing.xs,
    backgroundColor: colors.mintFaint,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  locationHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  coords: {
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  mapButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
  },
});
