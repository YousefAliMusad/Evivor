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

import { getServices } from '@/services/registry';
import type { LinkedElder } from '@/types/models';
import { friendlyError } from '@/utils/errors';

type LoadStatus = 'loading' | 'ready' | 'error';

export interface EldersContextValue {
  status: LoadStatus;
  elders: LinkedElder[];
  selectedId: string | null;
  selected: LinkedElder | null;
  errorMessage: string | null;
  refreshSignal: number;
  reload: () => void;
  select: (elderId: string) => Promise<void>;
  linkElder: (elder: { id: string; fullName: string }) => Promise<void>;
  bumpRefresh: () => void;
}

const EldersContext = createContext<EldersContextValue | undefined>(undefined);

export function EldersProvider({ children }: { children: ReactNode }) {
  const services = useMemo(() => getServices(), []);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [elders, setElders] = useState<LinkedElder[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const selectedRef = useRef<string | null>(null);

  const applySelection = useCallback(
    async (nextId: string | null) => {
      selectedRef.current = nextId;
      setSelectedId(nextId);
      if (nextId) {
        await services.sessionStore.setSelectedElder(nextId);
      }
    },
    [services],
  );

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');

    void (async () => {
      try {
        const [storedId, list] = await Promise.all([
          services.sessionStore.getSelectedElder(),
          services.api.listElders(),
        ]);
        if (cancelled) {
          return;
        }
        setElders(list);
        setErrorMessage(null);
        const valid = list.some((elder) => elder.id === storedId);
        const nextId = valid ? storedId : (list[0]?.id ?? null);
        if (nextId !== storedId) {
          await applySelection(nextId);
        } else {
          selectedRef.current = nextId;
          setSelectedId(nextId);
        }
        if (!cancelled) {
          setStatus('ready');
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        setErrorMessage(friendlyError(error));
        setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applySelection, attempt, services]);

  const reload = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  const select = useCallback(
    async (elderId: string) => {
      await applySelection(elderId);
      setRefreshSignal((value) => value + 1);
    },
    [applySelection],
  );

  const linkElder = useCallback(
    async (elder: { id: string; fullName: string }) => {
      await applySelection(elder.id);
      try {
        const list = await services.api.listElders();
        setElders(list);
      } catch {
        setElders((current) => [
          ...current.filter((item) => item.id !== elder.id),
          {
            id: elder.id,
            fullName: elder.fullName,
            age: null,
            linkedAt: new Date().toISOString(),
            deviceStatus: 'not_registered',
            activeAlertCount: 0,
          },
        ]);
      }
      setRefreshSignal((value) => value + 1);
    },
    [applySelection, services],
  );

  const bumpRefresh = useCallback(() => {
    setRefreshSignal((value) => value + 1);
    void services.api
      .listElders()
      .then((list) => {
        setElders(list);
        if (
          selectedRef.current &&
          !list.some((elder) => elder.id === selectedRef.current)
        ) {
          void applySelection(list[0]?.id ?? null);
        }
      })
      .catch(() => {
        // Keep the last known list when a refresh fails in the background.
      });
  }, [applySelection, services]);

  const selected = useMemo(
    () => elders.find((elder) => elder.id === selectedId) ?? null,
    [elders, selectedId],
  );

  const value = useMemo<EldersContextValue>(
    () => ({
      status,
      elders,
      selectedId,
      selected,
      errorMessage,
      refreshSignal,
      reload,
      select,
      linkElder,
      bumpRefresh,
    }),
    [
      status,
      elders,
      selectedId,
      selected,
      errorMessage,
      refreshSignal,
      reload,
      select,
      linkElder,
      bumpRefresh,
    ],
  );

  return (
    <EldersContext.Provider value={value}>{children}</EldersContext.Provider>
  );
}

export function useElders(): EldersContextValue {
  const context = useContext(EldersContext);
  if (!context) {
    throw new Error('useElders must be used within an EldersProvider.');
  }
  return context;
}
