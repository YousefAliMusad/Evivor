import { useCallback, useEffect, useMemo, useState } from 'react';

import { getServices } from '@/services/registry';
import type { BaselineActivity, BaselineStatus } from '@/types/models';
import { BASELINE_CONSENT_VERSION, hasEnoughWindows } from '@/utils/baseline';
import { errorCode, friendlyError, messageForCode } from '@/utils/errors';

type LoadStatus = 'loading' | 'ready' | 'error';
type Outcome = 'cancelled' | 'expired' | null;

export interface UseBaselineResult {
  status: LoadStatus;
  baseline: BaselineStatus | null;
  errorMessage: string | null;
  busy: boolean;
  actionError: string | null;
  outcome: Outcome;
  reload: () => void;
  startSession: (
    activity: BaselineActivity,
    targetSamples?: number,
  ) => Promise<boolean>;
  completeSession: () => Promise<boolean>;
  cancelSession: () => Promise<boolean>;
}

// Thin view-model over the baseline API. Every mutation re-reads the server state
// so the UI never shows a locally invented baseline.
export function useBaseline(elderId?: string): UseBaselineResult {
  const services = useMemo(() => getServices(), []);
  const [baseline, setBaseline] = useState<BaselineStatus | null>(null);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);

  // Reset to the loading state when the target or reload token changes, without
  // writing state synchronously inside the effect (React render-phase adjustment).
  const requestKey = `${elderId ?? ''}#${bump}`;
  const [activeRequest, setActiveRequest] = useState(requestKey);
  if (activeRequest !== requestKey) {
    setActiveRequest(requestKey);
    setStatus('loading');
    setErrorMessage(null);
  }

  useEffect(() => {
    let cancelled = false;
    services.api
      .getBaseline(elderId)
      .then((next) => {
        if (cancelled) {
          return;
        }
        setBaseline(next);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setErrorMessage(friendlyError(error));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [services, elderId, bump]);

  const reload = useCallback(() => {
    setOutcome(null);
    setBump((value) => value + 1);
  }, []);

  const refreshSilently = useCallback(async () => {
    const next = await services.api.getBaseline(elderId);
    setBaseline(next);
    setStatus('ready');
  }, [services, elderId]);

  const startSession = useCallback(
    async (activity: BaselineActivity, targetSamples?: number) => {
      setBusy(true);
      setActionError(null);
      setOutcome(null);
      try {
        await services.api.startBaselineSession({
          activity,
          consentVersion: BASELINE_CONSENT_VERSION,
          targetSamples,
          elderId,
        });
        await refreshSilently();
        return true;
      } catch (error) {
        setActionError(friendlyError(error));
        if (errorCode(error) === 'baseline_session_expired') {
          setOutcome('expired');
        }
        return false;
      } finally {
        setBusy(false);
      }
    },
    [services, elderId, refreshSilently],
  );

  const completeSession = useCallback(async () => {
    const session = baseline?.currentSession;
    if (!session) {
      return false;
    }
    // Integrity guard: never ask the backend to finalize without genuine windows.
    if (!hasEnoughWindows(session)) {
      setActionError(messageForCode('baseline_samples_insufficient'));
      return false;
    }
    setBusy(true);
    setActionError(null);
    try {
      await services.api.completeBaselineSession(session.id, elderId);
      await refreshSilently();
      return true;
    } catch (error) {
      setActionError(friendlyError(error));
      if (errorCode(error) === 'baseline_session_expired') {
        setOutcome('expired');
      }
      return false;
    } finally {
      setBusy(false);
    }
  }, [baseline, services, elderId, refreshSilently]);

  const cancelSession = useCallback(async () => {
    const session = baseline?.currentSession;
    if (!session) {
      return false;
    }
    setBusy(true);
    setActionError(null);
    try {
      await services.api.cancelBaselineSession(session.id, elderId);
      await refreshSilently();
      setOutcome('cancelled');
      return true;
    } catch (error) {
      setActionError(friendlyError(error));
      return false;
    } finally {
      setBusy(false);
    }
  }, [baseline, services, elderId, refreshSilently]);

  return {
    status,
    baseline,
    errorMessage,
    busy,
    actionError,
    outcome,
    reload,
    startSession,
    completeSession,
    cancelSession,
  };
}
