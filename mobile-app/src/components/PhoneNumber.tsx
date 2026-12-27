import { StyleSheet } from 'react-native';

import { formatPhone, ltr } from '@/utils/format';
import { AppText, type AppTextProps } from './AppText';

interface PhoneNumberProps extends Omit<AppTextProps, 'children'> {
  phone: string;
}

/**
 * Renders a phone number in the order it is dialled regardless of the surrounding Arabic RTL
 * layout. Formatting is display-only; the stored value is never changed.
 */
export function PhoneNumber({ phone, style, ...rest }: PhoneNumberProps) {
  return (
    <AppText
      {...rest}
      accessibilityLabel={rest.accessibilityLabel ?? `رقم الموبايل ${formatPhone(phone)}`}
      style={[styles.phone, style]}
    >
      {ltr(formatPhone(phone))}
    </AppText>
  );
}

const styles = StyleSheet.create({
  phone: {
    writingDirection: 'ltr',
    textAlign: 'left',
  },
});
