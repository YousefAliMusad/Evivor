// 10.0.2.2 is the Android emulator's alias for the host machine running Flask.
const FALLBACK_API_URL = 'http://10.0.2.2:5000';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? FALLBACK_API_URL
).replace(/\/+$/, '');

export const REQUEST_TIMEOUT_MS = 15_000;
