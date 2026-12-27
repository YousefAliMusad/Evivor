import { Redirect, Stack } from 'expo-router';

import { BootSplash } from '@/components/BootSplash';
import { useSession } from '@/state/SessionProvider';
import { colors } from '@/theme';

export default function ElderLayout() {
  const { status, account } = useSession();

  if (status === 'restoring') {
    return <BootSplash message="بنفتح حسابك..." />;
  }
  if (!account) {
    return <Redirect href="/welcome" />;
  }
  if (account.role !== 'elder') {
    return <Redirect href="/caregiver" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.ivory },
      }}
    />
  );
}
