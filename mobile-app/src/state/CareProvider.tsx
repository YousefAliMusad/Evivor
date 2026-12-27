import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { BootSplash } from '@/components/BootSplash';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { StateView } from '@/components/StateView';
import { getServices } from '@/services/registry';
import type { DeviceService } from '@/services/DeviceService';
import type { Alert, CareSnapshot, VitalReading } from '@/types/models';
import { getActiveAlerts, getLatestReading } from '@/utils/careSelectors';
import { friendlyError } from '@/utils/errors';

type LoadStatus = 'loading' | 'ready' | 'error';

export interface CareContextValue {
  status: LoadStatus;
  snapshot: CareSnapshot | null;
  errorMessage: string | null;
  latestReading: VitalReading | null;
  activeAlerts: Alert[];
  acknowledgingAlertId: string | null;
  acknowledgeError: string | null;
  acknowledgeAlert: (alertId: string) => Promise<void>;
  reload: () => void;
  refresh: () => Promise<void>;
}

export interface ReadyCareContextValue extends CareContextValue {
  snapshot: CareSnapshot;
}

const CareContext = createContext<CareContextValue | undefined>(undefined);

function snapshotKey(snapshot: CareSnapshot): string {
  return [
    snapshot.profile.id,
    snapshot.profile.fullName,
    snapshot.profile.chronicConditions ?? '',
    snapshot.device
      ? `${snapshot.device.status}:${snapshot.device.lastSyncAt}:${snapshot.device.batteryPercent}`
      : 'no-device',
    snapshot.latestReading?.id ?? 'no-reading',
    snapshot.readings.length,
    snapshot.alerts.map((alert) => `${alert.id}:${alert.status}`).join(','),
    snapshot.caregivers.map((caregiver) => caregiver.id).join(','),
    snapshot.isDemo ? 'demo' : 'live',
  ].join('|');
}

interface CareProviderProps {
  elderId: string;
  caregiverId: string;
  service?: DeviceService;
  refreshSignal?: number;
  children: ReactNode;
}

export function CareProvider({
  elderId,
  caregiverId,
  service,
  refreshSignal = 0,
  children,
}: CareProviderProps) {
  const dataService = useMemo(
    () => service ?? getServices().deviceService,
    [service],
  );
  const [snapshot, setSnapshot] = useState<CareSnapshot | null>(null);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [acknowledgingAlertId, setAcknowledgingAlertId] = useState<string | null>(
    null,
  );
  const [acknowledgeError, setAcknowledgeError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const mounted = useRef(true);
  const inFlightRefresh = useRef<Promise<void> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setErrorMessage(null);

    dataService
      .getCareSnapshot(elderId)
      .then((next) => {
        if (cancelled) {
          return;
        }
        setSnapshot(next);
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
  }, [dataService, elderId, loadAttempt]);

  const silentRefresh = useCallback(async () => {
    // Polls and manual refreshes share one request; an overlapping call reuses the pending one.
    if (inFlightRefresh.current) {
      return inFlightRefresh.current;
    }
    const task = (async () => {
      try {
        const next = await dataService.getCareSnapshot(elderId);
        if (mounted.current) {
          setSnapshot((current) =>
            current && snapshotKey(current) === snapshotKey(next) ? current : next,
          );
          setStatus('ready');
          setErrorMessage(null);
        }
      } catch (error) {
        if (mounted.current) {
          setErrorMessage(friendlyError(error));
          setStatus((current) => (current === 'ready' ? current : 'error'));
        }
      } finally {
        inFlightRefresh.current = null;
      }
    })();
    inFlightRefresh.current = task;
    return task;
  }, [dataService, elderId]);

  useEffect(() => {
    if (refreshSignal > 0) {
      void silentRefresh();
    }
  }, [refreshSignal, silentRefresh]);

  const reload = useCallback(() => {
    setLoadAttempt((attempt) => attempt + 1);
  }, []);

  const refresh = silentRefresh;

  const latestReading = useMemo(
    () =>
      snapshot
        ? (snapshot.latestReading ?? getLatestReading(snapshot.readings))
        : null,
    [snapshot],
  );

  const activeAlerts = useMemo(
    () => (snapshot ? getActiveAlerts(snapshot.alerts) : []),
    [snapshot],
  );

  const acknowledgeAlert = useCallback(
    async (alertId: string) => {
      if (!snapshot || acknowledgingAlertId) {
        return;
      }
      setAcknowledgingAlertId(alertId);
      setAcknowledgeError(null);
      try {
        const updated = await dataService.acknowledgeAlert({
          alertId,
          caregiverId,
        });
        setSnapshot((current) =>
          current
            ? {
                ...current,
                alerts: current.alerts.map((alert) =>
                  alert.id === updated.id ? updated : alert,
                ),
              }
            : current,
        );
      } catch (error) {
        if (mounted.current) {
          setAcknowledgeError(friendlyError(error));
        }
      } finally {
        if (mounted.current) {
          setAcknowledgingAlertId(null);
        }
      }
    },
    [acknowledgingAlertId, caregiverId, dataService, snapshot],
  );

  const value = useMemo<CareContextValue>(
    () => ({
      status,
      snapshot,
      errorMessage,
      latestReading,
      activeAlerts,
      acknowledgingAlertId,
      acknowledgeError,
      acknowledgeAlert,
      reload,
      refresh,
    }),
    [
      status,
      snapshot,
      errorMessage,
      latestReading,
      activeAlerts,
      acknowledgingAlertId,
      acknowledgeError,
      acknowledgeAlert,
      reload,
      refresh,
    ],
  );

  // Every consumer reads a ready snapshot; guard the first render and load failures here.
  if (!snapshot) {
    if (status === 'error') {
      return (
        <Screen>
          <StateView
            action={<Button label="جرّب تاني" onPress={reload} />}
            icon="cloud-offline-outline"
            message={errorMessage ?? undefined}
            title="مش قادرين نجيب البيانات"
            tone="critical"
          />
        </Screen>
      );
    }
    return <BootSplash message="بنجيب آخر القياسات..." />;
  }

  return <CareContext.Provider value={value}>{children}</CareContext.Provider>;
}

export function useCare(): CareContextValue {
  const context = useContext(CareContext);
  if (!context) {
    throw new Error('useCare must be used within a CareProvider.');
  }
  return context;
}

export function useCareData(): ReadyCareContextValue {
  const care = useCare();
  if (!care.snapshot) {
    throw new Error('Care data is not ready yet.');
  }
  return { ...care, snapshot: care.snapshot };
}
