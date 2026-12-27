import { Ionicons } from '@expo/vector-icons';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { AppText } from '@/components/AppText';
import { BootSplash } from '@/components/BootSplash';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { InlineError } from '@/components/StateView';
import { SectionHeader } from '@/components/SectionHeader';
import { TextField } from '@/components/TextField';
import type { RegisterInput } from '@/services/api/EvivorApi';
import { useSession } from '@/state/SessionProvider';
import { colors, radius, spacing } from '@/theme';
import { friendlyError, friendlyFieldErrors } from '@/utils/errors';
import { directionalIcon } from '@/utils/labels';
import {
  isReasonableAge,
  isValidEgyptianPhone,
  isValidEmail,
  normalizePhoneInput,
} from '@/utils/validation';

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export default function RegisterScreen() {
  const { role } = useLocalSearchParams<{ role?: string }>();
  const isElder = role === 'elder';
  const { status, account, register } = useSession();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [age, setAge] = useState('');
  const [bloodType, setBloodType] = useState('');
  const [allergies, setAllergies] = useState('');
  const [conditions, setConditions] = useState('');
  const [notes, setNotes] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  if (status === 'restoring') {
    return <BootSplash message="بنفتح حسابك..." />;
  }
  if (status === 'signedIn' && account) {
    return (
      <Redirect href={account.role === 'caregiver' ? '/caregiver' : '/elder'} />
    );
  }

  const minPassword = isElder ? 6 : 8;

  const validate = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    if (fullName.trim().length < 2) {
      errors.fullName = 'اكتب الاسم بالكامل.';
    }
    if (!isValidEgyptianPhone(phone)) {
      errors.phone = 'اكتب رقم موبايل مصري صحيح، زي 01012345678.';
    }
    if (password.length < minPassword) {
      errors.password = `كلمة السر لازم ${minPassword} حروف أو أرقام على الأقل.`;
    }
    if (!isElder && email.trim() && !isValidEmail(email)) {
      errors.email = 'الإيميل مش مكتوب صح.';
    }
    if (isElder && !isReasonableAge(age)) {
      errors.age = 'اكتب سن بين 1 و 120.';
    }
    if (isElder && contactPhone.trim() && !isValidEgyptianPhone(contactPhone)) {
      errors.contactPhone = 'رقم الطوارئ مش مكتوب صح.';
    }
    return errors;
  };

  const submit = async () => {
    if (submitting) {
      return;
    }
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('راجع الخانات المعلّمة وجرّب تاني.');
      return;
    }
    setError(null);
    setSubmitting(true);

    const base = {
      fullName: fullName.trim(),
      phone: normalizePhoneInput(phone),
      password,
    };

    const input: RegisterInput = isElder
      ? {
          ...base,
          role: 'elder',
          profile: {
            ageYears: age.trim() ? Number(age) : undefined,
            bloodType: bloodType || undefined,
            allergies: allergies.trim() || undefined,
            chronicConditions: conditions.trim() || undefined,
            medicalNotes: notes.trim() || undefined,
            emergencyContactName: contactName.trim() || undefined,
            emergencyContactPhone: contactPhone.trim()
              ? normalizePhoneInput(contactPhone)
              : undefined,
          },
        }
      : {
          ...base,
          role: 'caregiver',
          email: email.trim() || undefined,
          avatarUrl: avatarUrl.trim() || undefined,
        };

    try {
      const next = await register(input);
      router.replace(next.role === 'caregiver' ? '/caregiver' : '/elder');
    } catch (caught) {
      const backendFields = friendlyFieldErrors(caught);
      setFieldErrors({
        fullName: backendFields.full_name,
        phone: backendFields.phone,
        password: backendFields.password,
        email: backendFields.email,
        age: backendFields['profile.age_years'],
        bloodType: backendFields['profile.blood_type'],
      });
      setError(friendlyError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <Screen>
        <Pressable
          accessibilityLabel="رجوع"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => router.back()}
          style={styles.back}
        >
          <Ionicons color={colors.teal} name={directionalIcon('back')} size={22} />
          <AppText tone="teal" variant="label">
            رجوع
          </AppText>
        </Pressable>

        <View style={styles.head}>
          <BrandMark size={40} />
          <AppText variant="title">
            {isElder ? 'حساب صاحب الجهاز' : 'حساب فرد من فريق الرعاية'}
          </AppText>
          <AppText tone="muted" variant="body">
            {isElder
              ? 'املأ بياناتك مرة واحدة، وبعدها تقدر تدخل بكلمة السر على طول.'
              : 'حسابك بيخليك تتابع كل اللي مربوطين بيك من موبايلك.'}
          </AppText>
        </View>

        {error ? <InlineError message={error} /> : null}

        <SectionHeader first title="البيانات الأساسية" />
        <TextField
          autoCapitalize="words"
          autoComplete="name"
          error={fieldErrors.fullName}
          label="الاسم بالكامل"
          onChangeText={setFullName}
          placeholder={isElder ? 'مثال: فاطمة الحسن' : 'مثال: أمينة الحسن'}
          testID="register-name"
          value={fullName}
        />
        <TextField
          autoComplete="tel"
          error={fieldErrors.phone}
          hint="الرقم ده هو اللي هتدخل بيه."
          keyboardType="phone-pad"
          label="رقم الموبايل"
          ltr
          onChangeText={setPhone}
          placeholder="01012345678"
          testID="register-phone"
          value={phone}
        />
        <TextField
          autoComplete="new-password"
          error={fieldErrors.password}
          hint={
            isElder
              ? 'على الأقل 6 حروف أو أرقام، وسهلة تفتكرها.'
              : 'على الأقل 8 حروف أو أرقام.'
          }
          label="كلمة السر"
          onChangeText={setPassword}
          secure
          testID="register-password"
          value={password}
        />

        {isElder ? (
          <>
            <SectionHeader
              caption="تقدر تسيبها فاضية وتكملها بعدين مع فريق الرعاية."
              title="معلومات صحية (اختياري)"
            />
            <Card style={styles.group}>
              <TextField
                error={fieldErrors.age}
                keyboardType="number-pad"
                label="السن"
                onChangeText={setAge}
                placeholder="مثال: 78"
                testID="register-age"
                value={age}
              />
              <View style={styles.chipsWrap}>
                <AppText tone="muted" variant="label">
                  فصيلة الدم
                </AppText>
                <View style={styles.chips}>
                  {BLOOD_TYPES.map((type) => {
                    const selected = bloodType === type;
                    return (
                      <Pressable
                        accessibilityLabel={`فصيلة الدم ${type}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        key={type}
                        onPress={() =>
                          setBloodType((current) =>
                            current === type ? '' : type,
                          )
                        }
                        style={[styles.chip, selected && styles.chipSelected]}
                      >
                        <AppText
                          tone={selected ? 'inverse' : 'muted'}
                          variant="label"
                        >
                          {type}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <TextField
                label="حساسية من حاجة؟"
                multiline
                onChangeText={setAllergies}
                placeholder="مثال: البنسلين"
                testID="register-allergies"
                value={allergies}
              />
              <TextField
                label="أمراض مزمنة"
                multiline
                onChangeText={setConditions}
                placeholder="مثال: الضغط والسكر وأي مرض مزمن تاني"
                testID="register-conditions"
                value={conditions}
              />
              <TextField
                label="ملاحظات للفريق"
                multiline
                onChangeText={setNotes}
                placeholder="أي حاجة مهم فريق الرعاية يعرفها"
                value={notes}
              />
            </Card>

            <SectionHeader title="شخص للطوارئ (اختياري)" />
            <Card style={styles.group}>
              <TextField
                autoCapitalize="words"
                label="اسم الشخص"
                onChangeText={setContactName}
                value={contactName}
              />
              <TextField
                error={fieldErrors.contactPhone}
                keyboardType="phone-pad"
                label="رقم تليفونه"
                ltr
                onChangeText={setContactPhone}
                placeholder="01012345678"
                value={contactPhone}
              />
            </Card>
          </>
        ) : (
          <>
            <SectionHeader
              caption="بنستخدمه لو حبيت نوصلك رسالة عن حسابك."
              title="بيانات إضافية (اختياري)"
            />
            <TextField
              autoComplete="email"
              error={fieldErrors.email}
              keyboardType="email-address"
              label="الإيميل"
              ltr
              onChangeText={setEmail}
              placeholder="name@example.com"
              testID="register-email"
              value={email}
            />
            <TextField
              hint="لينك صورة بصيغة https، لو تحب تظهر صورتك للفريق."
              keyboardType="url"
              label="لينك الصورة الشخصية"
              ltr
              onChangeText={setAvatarUrl}
              placeholder="https://..."
              value={avatarUrl}
            />
          </>
        )}

        <Button
          label="إنشاء الحساب"
          loading={submitting}
          loadingLabel="بنعمل الحساب..."
          onPress={() => {
            void submit();
          }}
          testID="register-submit"
        />

        <View style={styles.switchRow}>
          <AppText tone="muted" variant="body">
            عندك حساب؟
          </AppText>
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              router.replace({
                pathname: '/auth/login',
                params: { role: isElder ? 'elder' : 'caregiver' },
              })
            }
          >
            <AppText tone="teal" variant="bodyStrong">
              سجّل دخول
            </AppText>
          </Pressable>
        </View>

        <AppText align="center" tone="subtle" variant="caption">
          بياناتك بتتخزن بأمان، وبتظهر بس لفريق الرعاية المرتبط بحسابك.
        </AppText>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    minHeight: 40,
  },
  head: {
    gap: spacing.sm,
  },
  group: {
    gap: spacing.md,
  },
  chipsWrap: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    minWidth: 56,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
  },
  chipSelected: {
    backgroundColor: colors.deepTeal,
    borderColor: colors.deepTeal,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
