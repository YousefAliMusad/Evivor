import { ApiError } from '@/services/api/ApiClient';

const MESSAGES: Record<string, string> = {
  network_error:
    'مش قادرين نوصل للسيرفر. اتأكد إن الإنترنت شغال وجرّب تاني.',
  invalid_credentials: 'رقم الموبايل أو كلمة السر مش مظبوطين.',
  phone_taken: 'الرقم ده متسجل قبل كده. جرّب تسجّل دخول.',
  too_many_attempts: 'محاولات كتير ورا بعض. استنى شوية وجرّب تاني.',
  validation_failed: 'في بيانات محتاجة تتظبط. راجع الخانات المعلّمة.',
  elder_not_found: 'الشخص ده مش في قائمتك دلوقتي.',
  caregiver_not_found: 'الشخص ده مش في فريق الرعاية بتاعك.',
  alert_not_found: 'التنبيه ده مش موجود.',
  invitation_invalid: 'الرمز ده مش صحيح. راجعه وجرّب تاني.',
  invitation_used: 'الرمز ده اتستخدم قبل كده. اطلب رمز جديد.',
  invitation_cancelled: 'الرمز ده اتلغى. اطلب رمز جديد.',
  invitation_expired: 'الرمز ده خلصت مدته. اطلب رمز جديد.',
  invitation_unavailable: 'مقدرناش نعمل رمز دلوقتي. جرّب تاني.',
  already_linked: 'إنت مربوط بالشخص ده بالفعل.',
  forbidden_role: 'الحساب ده مش مسموح له يعمل الخطوة دي.',
  unauthenticated: 'محتاج تسجّل دخول تاني.',
  token_expired: 'محتاج تسجّل دخول تاني.',
  invalid_refresh_token: 'محتاج تسجّل دخول تاني.',
  consent_required: 'لازم توافق الأول قبل ما نبدأ جمع بيانات المعايرة.',
  baseline_session_not_found: 'جلسة المعايرة دي مش موجودة دلوقتي.',
  baseline_session_not_active: 'الجلسة دي خلصت أو اتلغت، ابدأ واحدة جديدة.',
  baseline_session_expired: 'جلسة المعايرة خلصت مدتها، ابدأ واحدة جديدة.',
  baseline_session_active: 'في جلسة معايرة شغالة بالفعل.',
  baseline_samples_insufficient:
    'لسه مفيش نوافذ حركة حقيقية كفاية من السوار، فمش هنقفل المعايرة دلوقتي.',
};

const FIELD_MESSAGES: Record<string, string> = {
  required: 'الخانة دي مطلوبة.',
  too_short: 'الكلام ده أقصر من المطلوب.',
  too_long: 'الكلام ده أطول من المسموح.',
  invalid_phone: 'اكتب رقم موبايل مصري صحيح، زي 01012345678.',
  invalid_email: 'الإيميل مش مكتوب صح.',
  invalid_date: 'التاريخ مش مكتوب صح.',
  invalid_age: 'السن مش صحيح.',
  invalid_blood_type: 'فصيلة الدم مش صحيحة.',
};

const FALLBACK = 'حصلت مشكلة غير متوقعة. جرّب تاني بعد شوية.';

export function errorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

// Lets callers render a known code (e.g. a client-side guard) with the same copy.
export function messageForCode(code: string): string {
  return MESSAGES[code] ?? FALLBACK;
}

export function friendlyError(error: unknown): string {
  const code = errorCode(error);
  return (code && MESSAGES[code]) || FALLBACK;
}

export function friendlyFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.details?.fields) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(error.details.fields).map(([field, code]) => [
      field,
      FIELD_MESSAGES[code] ?? FALLBACK,
    ]),
  );
}
