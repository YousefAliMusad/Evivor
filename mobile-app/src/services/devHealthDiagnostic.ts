import { useEffect, useState } from 'react';

import { API_BASE_URL } from '@/config';

// TEMPORARY development-only health diagnostic.
export const DEV_HEALTH_URL = `${API_BASE_URL}/health`;
const DIAG_TIMEOUT_MS = 10_000;

export interface DevHealthDiagnosticState {
  phase: 'checking' | 'success' | 'failure';
  url: string;
  apiBaseUrl: string;
  httpStatus: number | null;
  body: string | null;
  errorName: string | null;
  errorMessage: string | null;
  timedOut: boolean;
  durationMs: number | null;
}

function describeError(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    const causeText = cause
      ? ` | cause: ${cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)}`
      : '';
    return { name: error.name, message: `${error.message}${causeText}` };
  }
  return { name: typeof error, message: String(error) };
}

function initialHealthState(): DevHealthDiagnosticState {
  return {
    phase: 'checking',
    url: DEV_HEALTH_URL,
    apiBaseUrl: API_BASE_URL,
    httpStatus: null,
    body: null,
    errorName: null,
    errorMessage: null,
    timedOut: false,
    durationMs: null,
  };
}

async function checkHealth(): Promise<DevHealthDiagnosticState> {
  const startedAt = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DIAG_TIMEOUT_MS);

  try {
    const response = await fetch(DEV_HEALTH_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = await response.text();
    return {
      ...initialHealthState(),
      phase: response.ok ? 'success' : 'failure',
      httpStatus: response.status,
      body,
      timedOut: false,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    const described = describeError(error);
    return {
      ...initialHealthState(),
      phase: 'failure',
      errorName: described.name,
      errorMessage: described.message,
      timedOut,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function useDevHealthDiagnostic(): DevHealthDiagnosticState {
  const [state, setState] = useState<DevHealthDiagnosticState>(initialHealthState);

  useEffect(() => {
    if (!__DEV__ || process.env.NODE_ENV === 'test') {
      return;
    }
    let cancelled = false;
    void checkHealth().then((next) => {
      if (!cancelled) {
        setState(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
