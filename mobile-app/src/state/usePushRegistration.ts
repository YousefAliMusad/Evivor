import { useEffect, useMemo } from 'react';

import { getServices } from '@/services/registry';

export function usePushRegistration(enabled: boolean): void {
  const services = useMemo(() => getServices(), []);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;

    void (async () => {
      const result = await services.push.obtainToken();
      if (cancelled || result.status !== 'granted') {
        return;
      }
      try {
        const stored = await services.sessionStore.getPushToken();
        if (stored === result.token) {
          return;
        }
        if (stored) {
          await services.api.unregisterPushToken(stored).catch(() => undefined);
        }
        await services.api.registerPushToken(result.token);
        await services.sessionStore.setPushToken(result.token);
      } catch {
        // Registration is best effort; alerts are still stored on the server.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, services]);
}
