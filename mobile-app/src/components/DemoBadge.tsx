import { StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';
import { AppText } from './AppText';

export function DemoBadge() {
  return (
    <View
      accessible
      accessibilityLabel="بيانات تجريبية"
      style={styles.pill}
      testID="demo-badge"
    >
      <View style={styles.dot} />
      <AppText style={styles.text} variant="caption">
        بيانات تجريبية
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    backgroundColor: colors.warningSoft,
    borderColor: '#EEDCB4',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.warning,
  },
  text: {
    color: colors.warning,
  },
});
