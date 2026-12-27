const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const LRI = '\u2066';
const PDI = '\u2069';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Keeps Latin runs (phones, codes, serials) in reading order inside Arabic text.
export function ltr(value: string): string {
  return `${LRI}${value}${PDI}`;
}

interface CountForms {
  one: string;
  two: string;
  few: string;
  many: string;
}

export function countPhrase(count: number, forms: CountForms): string {
  if (count === 1) {
    return forms.one;
  }
  if (count === 2) {
    return forms.two;
  }
  if (count >= 3 && count <= 10) {
    return `${count} ${forms.few}`;
  }
  return `${count} ${forms.many}`;
}

const MINUTES: CountForms = { one: 'دقيقة', two: 'دقيقتين', few: 'دقايق', many: 'دقيقة' };
const HOURS: CountForms = { one: 'ساعة', two: 'ساعتين', few: 'ساعات', many: 'ساعة' };
const DAYS: CountForms = { one: 'يوم', two: 'يومين', few: 'أيام', many: 'يوم' };
const PEOPLE: CountForms = { one: 'شخص واحد', two: 'شخصين', few: 'أشخاص', many: 'شخص' };
const ALERTS: CountForms = { one: 'تنبيه واحد', two: 'تنبيهين', few: 'تنبيهات', many: 'تنبيه' };

export function peopleCount(count: number): string {
  return countPhrase(count, PEOPLE);
}

export function alertsCount(count: number): string {
  return countPhrase(count, ALERTS);
}

export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  const hours = date.getHours();
  const period = hours < 12 ? 'ص' : 'م';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${pad(date.getMinutes())} ${period}`;
}

export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor(
    (now.getTime() - new Date(iso).getTime()) / 60_000,
  );
  if (minutes < 1) {
    return 'دلوقتي';
  }
  if (minutes < 60) {
    return `من ${countPhrase(minutes, MINUTES)}`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `من ${countPhrase(hours, HOURS)}`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) {
    return 'امبارح';
  }
  return `من ${countPhrase(days, DAYS)}`;
}

export function formatAlertTimestamp(
  iso: string,
  now: Date = new Date(),
): string {
  const date = new Date(iso);
  const time = formatClockTime(iso);
  if (isSameCalendarDay(date, now)) {
    return `النهارده، ${time}`;
  }
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (isSameCalendarDay(date, yesterday)) {
    return `امبارح، ${time}`;
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]}، ${time}`;
}

export function formatDateOnly(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) {
    return isoDate;
  }
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(safe / 60)}:${pad(safe % 60)}`;
}

export function formatPhone(phone: string): string {
  const compact = phone.replace(/[\s()-]/g, '');
  const egyptian = /^\+20(\d{10})$/.exec(compact);
  if (egyptian) {
    // Keep the +20 country code exactly as stored; only add readable spacing.
    const rest = egyptian[1];
    return `+20 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`;
  }
  if (/^01\d{9}$/.test(compact)) {
    return `${compact.slice(0, 4)} ${compact.slice(4, 7)} ${compact.slice(7)}`;
  }
  return phone;
}

export function formatAge(age: number | null): string | null {
  if (age === null) {
    return null;
  }
  return `${age} سنة`;
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '؟';
  }
  if (/[\u0600-\u06FF]/.test(parts[0][0])) {
    return parts[0][0];
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function greetingFor(date: Date = new Date()): string {
  const hour = date.getHours();
  return hour >= 4 && hour < 12 ? 'صباح الخير' : 'مساء الخير';
}
