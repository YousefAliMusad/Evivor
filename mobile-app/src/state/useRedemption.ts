import { useMemo, useState } from 'react';

import type { RedeemInput } from '@/services/api/EvivorApi';
import { getServices } from '@/services/registry';
import { useElders } from '@/state/EldersProvider';
import { friendlyError } from '@/utils/errors';

type RedeemState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'success'; elder: { id: string; fullName: string } }
  | { status: 'error'; message: string };

export function useRedemption() {
  const services = useMemo(() => getServices(), []);
  const { linkElder } = useElders();
  const [state, setState] = useState<RedeemState>({ status: 'idle' });

  const redeem = async (input: RedeemInput) => {
    setState({ status: 'submitting' });
    try {
      const elder = await services.api.redeemInvitation(input);
      await linkElder(elder);
      setState({ status: 'success', elder });
    } catch (error) {
      setState({ status: 'error', message: friendlyError(error) });
    }
  };

  const reset = () => setState({ status: 'idle' });

  return {
    status: state.status,
    elder: state.status === 'success' ? state.elder : null,
    message: state.status === 'error' ? state.message : null,
    redeem,
    reset,
  };
}
