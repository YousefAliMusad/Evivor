import { Ionicons } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { StateView } from '@/components/StateView';
import { BootSplash } from '@/components/BootSplash';
import { CareProvider, useCare } from '@/state/CareProvider';
import { useCareLiveRefresh } from '@/state/useCareLive';
import { useElders } from '@/state/EldersProvider';
import { useSession } from '@/state/SessionProvider';
import { colors, fonts } from '@/theme';

export default function CaregiverTabsLayout() {
  const { account } = useSession();
  const { status, selectedId, refreshSignal, errorMessage, reload } = useElders();

  if (status === 'loading') {
    return <BootSplash message="بنجيب بيانات اللي بتتابعهم..." />;
  }

  if (status === 'error') {
    return (
      <Screen>
        <StateView
          action={<Button label="جرّب تاني" onPress={reload} variant="secondary" />}
          icon="cloud-offline-outline"
          message={errorMessage ?? undefined}
          title="مش قادرين نجيب القائمة"
          tone="critical"
        />
      </Screen>
    );
  }

  if (!account || !selectedId) {
    return <Redirect href="/caregiver/add" />;
  }

  return (
    <CareProvider
      caregiverId={account.id}
      elderId={selectedId}
      refreshSignal={refreshSignal}
    >
      <CareTabs />
    </CareProvider>
  );
}

function CareTabs() {
  const { activeAlerts } = useCare();
  useCareLiveRefresh();
  const badge = activeAlerts.length > 0 ? activeAlerts.length : undefined;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.deepTeal,
        tabBarInactiveTintColor: colors.subtle,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.label,
        tabBarBadgeStyle: styles.badge,
        sceneStyle: { backgroundColor: colors.ivory },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'الرئيسية',
          tabBarAccessibilityLabel: 'تبويب الرئيسية',
          tabBarButtonTestID: 'tab-dashboard',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              color={focused ? colors.deepTeal : colors.subtle}
              name={focused ? 'pulse' : 'pulse-outline'}
              size={23}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: 'التنبيهات',
          tabBarAccessibilityLabel:
            activeAlerts.length > 0
              ? `تبويب التنبيهات، ${activeAlerts.length} محتاج متابعة`
              : 'تبويب التنبيهات',
          tabBarBadge: badge,
          tabBarButtonTestID: 'tab-alerts',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              color={focused ? colors.deepTeal : colors.subtle}
              name={focused ? 'notifications' : 'notifications-outline'}
              size={23}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'السجل',
          tabBarAccessibilityLabel: 'تبويب السجل',
          tabBarButtonTestID: 'tab-history',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              color={focused ? colors.deepTeal : colors.subtle}
              name={focused ? 'stats-chart' : 'stats-chart-outline'}
              size={22}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'الإعدادات',
          tabBarAccessibilityLabel: 'تبويب الإعدادات',
          tabBarButtonTestID: 'tab-settings',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              color={focused ? colors.deepTeal : colors.subtle}
              name={focused ? 'settings' : 'settings-outline'}
              size={22}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    elevation: 12,
    shadowColor: '#1A3A36',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    paddingTop: 6,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  badge: {
    backgroundColor: colors.critical,
    color: colors.white,
    fontFamily: fonts.bold,
    fontSize: 10,
  },
});
