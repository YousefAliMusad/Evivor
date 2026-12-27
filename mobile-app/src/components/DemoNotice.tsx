import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';
import { AppText } from './AppText';

interface DemoNoticeProps {
  text?: string;
}

export function DemoNotice({
  text = 'دي عيّنة تجريبية. كل القراءات والتنبيهات هنا محاكاة، ومفيش سوار حقيقي متوصل.',
}: DemoNoticeProps) {
  return (
    <View style={styles.box}>
      <Ionicons
        color={colors.warning}
        name="information-circle-outline"
        size={18}
      />
      <AppText style={styles.text} tone="warning" variant="caption">
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderColor: '#F0E2C4',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.md,
  },
  text: {
    flex: 1,
  },
});
