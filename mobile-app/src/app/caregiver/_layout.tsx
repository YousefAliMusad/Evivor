import * as Notifications from 'expo-notifications';
import { Redirect, Stack, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { BootSplash } from '@/components/BootSplash';
import { markAlertPushed } from '@/services/alertNotifications';
import { alertTargetFrom, requestLocalAlertPermission } from '@/services/push';
import { EldersProvider, useElders } from '@/state/EldersProvider';
import { useSession } from '@/state/SessionProvider';
import { colors } from '@/theme';

export default function CaregiverLayout() {
  const { status, account } = useSession();

  if (status === 'restoring') {
    return <BootSplash message="بنفتح حسابك..." />;
  }
  if (!account) {
    return <Redirect href="/welcome" />;
  }
  if (account.role !== 'caregiver') {
    return <Redirect href="/elder" />;
  }

  return (
    <EldersProvider>
      <CaregiverShell />
    </EldersProvider>
  );
}

function CaregiverShell() {
  const router = useRouter();
  const { elders, status, select, bumpRefresh } = useElders();
  const handledInitial = useRef(false);

  useEffect(() => {
    void requestLocalAlertPermission()
      .then((granted) => {
        if (!granted) {
          console.warn('[EVIVor] Notifications are disabled; in-app alerts remain available.');
        }
      })
      .catch((error: unknown) => {
        const errorType = error instanceof Error ? error.name : 'unknown';
        console.warn(`[EVIVor] Could not request notification permission (${errorType}).`);
      });
  }, []);

  useEffect(() => {
    const openAlert = (response: Notifications.NotificationResponse | null) => {
      const target = alertTargetFrom(response);
      if (!target) {
        return;
      }
      markAlertPushed(target.alertId);
      Notifications.clearLastNotificationResponse();
      if (!elders.some((elder) => elder.id === target.elderId)) {
        bumpRefresh();
        return;
      }
      void select(target.elderId).then(() => {
        router.navigate({
          pathname: '/caregiver/alerts',
          params: { alertId: target.alertId },
        });
      });
    };

    // A cold-start tap must wait until the elder list is known, otherwise it is dropped.
    if (!handledInitial.current && status === 'ready') {
      handledInitial.current = true;
      openAlert(Notifications.getLastNotificationResponse());
    }
    const received = Notifications.addNotificationReceivedListener((notification) => {
      markAlertPushed(notification.request.content.data?.alertId);
      bumpRefresh();
    });
    const responded =
      Notifications.addNotificationResponseReceivedListener(openAlert);
    return () => {
      received.remove();
      responded.remove();
    };
  }, [bumpRefresh, elders, router, select, status]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.ivory },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="elders" options={{ presentation: 'modal' }} />
      <Stack.Screen name="add/index" />
      <Stack.Screen name="add/scan" />
      <Stack.Screen name="add/code" />
    </Stack>
  );
}
