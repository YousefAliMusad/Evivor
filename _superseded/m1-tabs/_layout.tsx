import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';

import { useCareData } from '@/state/CareProvider';
import { colors } from '@/theme';

export default function TabsLayout() {
  const { activeAlerts } = useCareData();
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
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarAccessibilityLabel: 'Dashboard tab',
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
          title: 'Alerts',
          tabBarAccessibilityLabel:
            activeAlerts.length > 0
              ? `Alerts tab, ${activeAlerts.length} needing attention`
              : 'Alerts tab',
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
          title: 'History',
          tabBarAccessibilityLabel: 'History tab',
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
          title: 'Settings',
          tabBarAccessibilityLabel: 'Settings tab',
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
  },
  label: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  badge: {
    backgroundColor: colors.critical,
    color: colors.white,
    fontSize: 9,
    fontWeight: '800',
  },
});
