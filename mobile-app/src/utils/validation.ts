export function normalizePhoneInput(value: string): string {
  return value.replace(/[\s\-()]/g, '');
}

export function isValidEgyptianPhone(value: string): boolean {
  const normalized = normalizePhoneInput(value);
  return /^(?:\+201\d{9}|01\d{9})$/.test(normalized);
}

export function isValidEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

export function isReasonableAge(value: string): boolean {
  if (value.trim() === '') {
    return true;
  }
  const age = Number(value);
  return Number.isInteger(age) && age >= 1 && age <= 120;
}
