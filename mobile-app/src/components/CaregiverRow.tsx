import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';
import type { Caregiver } from '@/types/models';
import { formatPhone } from '@/utils/format';
import { Avatar } from './Avatar';
import { AppText } from './AppText';
import { PhoneNumber } from './PhoneNumber';

interface CaregiverRowProps {
  caregiver: Caregiver;
  first?: boolean;
  showPhone?: boolean;
  right?: ReactNode;
}

export function CaregiverRow({
  caregiver,
  first = false,
  showPhone = false,
  right,
}: CaregiverRowProps) {
  const detail = caregiver.relationship ?? null;
  const phoneLabel = showPhone ? formatPhone(caregiver.phone) : null;

  return (
    <View
      accessible
      accessibilityLabel={`${caregiver.fullName}${detail ? `، ${detail}` : ''}${phoneLabel ? `، ${phoneLabel}` : ''}`}
      style={[styles.row, !first && styles.divider]}
    >
      <Avatar name={caregiver.fullName} size={42} />
      <View style={styles.textWrap}>
        <AppText variant="bodyStrong">{caregiver.fullName}</AppText>
        {detail ? (
          <AppText tone="muted" variant="caption">
            {detail}
          </AppText>
        ) : null}
        {showPhone ? (
          <PhoneNumber phone={caregiver.phone} tone="muted" variant="caption" />
        ) : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  divider: {
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  textWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
});
