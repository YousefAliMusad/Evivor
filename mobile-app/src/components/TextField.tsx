import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type TextInputProps,
} from 'react-native';

import { colors, radius, spacing, typeScale } from '@/theme';
import { AppText } from './AppText';

interface TextFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  error?: string | null;
  hint?: string;
  secure?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
  maxLength?: number;
  multiline?: boolean;
  ltr?: boolean;
  testID?: string;
  editable?: boolean;
  onSubmitEditing?: () => void;
  returnKeyType?: TextInputProps['returnKeyType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  secure = false,
  keyboardType,
  autoComplete,
  textContentType,
  maxLength,
  multiline = false,
  ltr = false,
  testID,
  editable = true,
  onSubmitEditing,
  returnKeyType,
  autoCapitalize = 'sentences',
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  return (
    <View style={styles.wrap}>
      <AppText tone="muted" variant="label">
        {label}
      </AppText>
      <View
        style={[
          styles.field,
          multiline && styles.fieldMultiline,
          focused && styles.focused,
          error ? styles.fieldError : null,
          !editable && styles.disabled,
        ]}
      >
        <TextInput
          accessibilityLabel={label}
          autoCapitalize={ltr ? 'none' : autoCapitalize}
          autoComplete={autoComplete}
          editable={editable}
          keyboardType={keyboardType}
          maxLength={maxLength}
          multiline={multiline}
          onBlur={() => setFocused(false)}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onSubmitEditing={onSubmitEditing}
          placeholder={placeholder}
          placeholderTextColor={colors.subtle}
          returnKeyType={returnKeyType}
          secureTextEntry={secure && !revealed}
          selectionColor={colors.tealSoft}
          scrollEnabled={!multiline}
          style={[
            styles.input,
            typeScale.body,
            ltr && styles.inputLtr,
            multiline && styles.inputMultiline,
          ]}
          testID={testID}
          textContentType={textContentType}
          value={value}
        />
        {secure ? (
          <Pressable
            accessibilityLabel={revealed ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => setRevealed((current) => !current)}
            style={styles.eye}
          >
            <Ionicons
              color={colors.subtle}
              name={revealed ? 'eye-off-outline' : 'eye-outline'}
              size={20}
            />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText tone="critical" variant="caption">
          {error}
        </AppText>
      ) : hint ? (
        <AppText tone="subtle" variant="caption">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.xs + 2,
  },
  field: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md + 2,
  },
  fieldMultiline: {
    minHeight: 104,
    alignItems: 'flex-start',
    paddingVertical: spacing.md,
  },
  focused: {
    borderColor: colors.tealSoft,
  },
  fieldError: {
    borderColor: colors.critical,
  },
  disabled: {
    backgroundColor: colors.ivoryDeep,
  },
  input: {
    flex: 1,
    color: colors.ink,
    paddingVertical: spacing.sm,
    textAlign: 'left',
  },
  inputLtr: {
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  inputMultiline: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  eye: {
    paddingStart: spacing.sm,
  },
});
