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

import { ApiError } from '@/services/api/ApiClient';
import type { AuthResult, RegisterInput } from '@/services/api/EvivorApi';
import { getServices } from '@/services/registry';
import type { Account, ElderlyProfile } from '@/types/models';

export type SessionStatus = 'restoring' | 'signedOut' | 'signedIn';

export interface SessionContextValue {
  status: SessionStatus;
  account: Account | null;
  elderProfile: ElderlyProfile | null;
  signIn(phone: string, password: string): Promise<Account>;
  register(input: RegisterInput): Promise<Account>;
  signOut(): Promise<void>;
  refreshMe(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

export function SessionProvider({ children }: { children: ReactNode }) {
  const services = useMemo(() => getServices(), []);
  const [status, setStatus] = useState<SessionStatus>('restoring');
  const [account, setAccount] = useState<Account | null>(null);
  const [elderProfile, setElderProfile] = useState<ElderlyProfile | null>(null);
  const accountRef = useRef<Account | null>(null);

  const applyAccount = useCallback((next: Account | null) => {
    accountRef.current = next;
    setAccount(next);
  }, []);

  useEffect(() => {
    let cancelled = false;

    // The client rotates refresh tokens; persist each rotation so a restart keeps the session.
    const unsubscribe = services.api.subscribeTokens((tokens) => {
      if (!tokens) {
        applyAccount(null);
        setElderProfile(null);
        setStatus('signedOut');
        void services.sessionStore.clear();
        return;
      }
      const currentAccount = accountRef.current;
      if (currentAccount) {
        void services.sessionStore.save({ tokens, account: currentAccount });
      }
    });

    void (async () => {
      const stored = await services.sessionStore.load();
      if (cancelled) {
        return;
      }
      if (!stored) {
        setStatus('signedOut');
        return;
      }
      services.api.setTokens(stored.tokens);
      applyAccount(stored.account);
      try {
        const me = await services.api.me();
        if (cancelled) {
          return;
        }
        applyAccount(me.account);
        setElderProfile(me.elderProfile);
        await services.sessionStore.save({
          tokens: services.api.getTokens() ?? stored.tokens,
          account: me.account,
        });
        if (!cancelled) {
          setStatus('signedIn');
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          services.api.setTokens(null);
          await services.sessionStore.clear();
          applyAccount(null);
          setStatus('signedOut');
        } else {
          // Offline: trust the stored session so the app still opens.
          setStatus('signedIn');
        }
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [applyAccount, services]);

  const finishAuth = useCallback(
    async (result: AuthResult) => {
      await services.sessionStore.save({
        tokens: result.tokens,
        account: result.account,
      });
      applyAccount(result.account);
      setElderProfile(result.elderProfile);
      setStatus('signedIn');
      return result.account;
    },
    [applyAccount, services],
  );

  const signIn = useCallback(
    (phone: string, password: string) =>
      services.api.login(phone, password).then(finishAuth),
    [finishAuth, services],
  );

  const register = useCallback(
    (input: RegisterInput) => services.api.register(input).then(finishAuth),
    [finishAuth, services],
  );

  const signOut = useCallback(async () => {
    const pushToken = await services.sessionStore.getPushToken();
    try {
      await services.api.logout(pushToken);
    } catch {
      // Sign out locally even when the server cannot be reached; the token still expires.
    }
    services.api.setTokens(null);
    await Promise.all([
      services.sessionStore.clear(),
      services.sessionStore.setPushToken(null),
    ]);
    applyAccount(null);
    setElderProfile(null);
    setStatus('signedOut');
  }, [applyAccount, services]);

  const refreshMe = useCallback(async () => {
    const me = await services.api.me();
    applyAccount(me.account);
    setElderProfile(me.elderProfile);
    const tokens = services.api.getTokens();
    if (tokens) {
      await services.sessionStore.save({ tokens, account: me.account });
    }
  }, [applyAccount, services]);

  const value = useMemo<SessionContextValue>(
    () => ({ status, account, elderProfile, signIn, register, signOut, refreshMe }),
    [status, account, elderProfile, signIn, register, signOut, refreshMe],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession must be used within a SessionProvider.');
  }
  return context;
}
