import { Redirect } from 'expo-router';

import { BootSplash } from '@/components/BootSplash';
import { useSession } from '@/state/SessionProvider';

export default function IndexScreen() {
  const { status, account } = useSession();

  if (status === 'restoring') {
    return <BootSplash message="بنفتح حسابك..." />;
  }
  if (!account) {
    return <Redirect href="/welcome" />;
  }
  return <Redirect href={account.role === 'caregiver' ? '/caregiver' : '/elder'} />;
}
