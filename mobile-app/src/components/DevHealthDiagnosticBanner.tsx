import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDevHealthDiagnostic } from '@/services/devHealthDiagnostic';

// TEMPORARY development-only on-screen diagnostic. Remove after LAN testing.
export function DevHealthDiagnosticBanner() {
  const insets = useSafeAreaInsets();
  const state = useDevHealthDiagnostic();

  if (!__DEV__ || process.env.NODE_ENV === 'test') {
    return null;
  }

  const ok = state.phase === 'success';
  const statusText =
    state.httpStatus === null
      ? 'no HTTP response'
      : `HTTP ${state.httpStatus}${ok ? ' OK' : ' FAILURE'}`;
  const errorText = state.errorName
    ? `${state.errorName}: ${state.errorMessage ?? ''}`
    : null;

  return (
    <View
      pointerEvents="none"
      style={[styles.container, { bottom: insets.bottom + 12 }]}
    >
      <Text style={styles.title}>DEV HEALTH DIAGNOSTIC</Text>
      <Text style={styles.line}>GET {state.url}</Text>
      <Text style={styles.line}>API_BASE_URL: {state.apiBaseUrl}</Text>
      {state.phase === 'checking' ? (
        <Text style={styles.line}>Checking...</Text>
      ) : (
        <>
          <Text style={[styles.result, ok ? styles.success : styles.failure]}>
            {ok ? 'SUCCESS' : 'FAILURE'} — {statusText}
            {state.durationMs === null ? '' : ` (${state.durationMs} ms)`}
          </Text>
          {state.timedOut ? (
            <Text style={[styles.line, styles.failure]}>
              TIMEOUT: AbortController fired after 10s
            </Text>
          ) : null}
          {errorText ? (
            <Text style={[styles.line, styles.failure]}>Error: {errorText}</Text>
          ) : null}
          {state.body ? (
            <Text style={styles.body}>Response: {state.body}</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 10,
    right: 10,
    zIndex: 9999,
    elevation: 9999,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#F5C542',
    backgroundColor: '#111827',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  title: {
    color: '#F5C542',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  line: {
    color: '#F9FAFB',
    fontSize: 11,
    lineHeight: 15,
  },
  result: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 2,
  },
  success: {
    color: '#4ADE80',
  },
  failure: {
    color: '#FCA5A5',
  },
  body: {
    color: '#E5E7EB',
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
});
