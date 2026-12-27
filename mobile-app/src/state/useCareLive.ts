import { useEffect } from 'react';
import { AppState } from 'react-native';

import { announcePolledAlerts } from '@/services/alertNotifications';
import { useCare } from '@/state/CareProvider';

export const CARE_POLL_INTERVAL_MS = 4_000;

/**
 * Keeps the caregiver dashboard current while it is on screen: immediate refresh on foreground,
 * then a 4-second poll. Polling stops when the app is backgrounded and when the provider unmounts
 * (logout or elder switch).
 */
export function useCareLiveRefresh(): void {
  const { refresh, snapshot } = useCare();

  useEffect(() => {
    if (snapshot) {
      void announcePolledAlerts(snapshot.profile.id, snapshot.alerts);
    }
  }, [snapshot]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) {
        timer = setInterval(() => {
          void refresh();
        }, CARE_POLL_INTERVAL_MS);
      }
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    if (AppState.currentState === 'active') {
      start();
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [refresh]);
}
