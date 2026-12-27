import { act, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { activeInvitation, ELDER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

describe('elder invitation status polling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns to the elder home when the QR is redeemed and stops polling', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.invitation = activeInvitation();
    const statusSpy = jest.spyOn(api, 'getCurrentInvitation');
    const caregiversSpy = jest.spyOn(api, 'listMyCaregivers');
    await renderRouter('./src/app', { initialUrl: '/elder/invite' });

    expect(await screen.findByText('في كود شغال بالفعل')).toBeTruthy();

    api.invitation = {
      ...activeInvitation(),
      status: 'consumed',
      consumedAt: new Date().toISOString(),
      consumedBy: { id: 'cg-layla', fullName: 'ليلى حداد' },
    };

    await waitFor(() => expect(screen).toHavePathname('/elder'), {
      timeout: 6000,
    });
    const notice = await screen.findByTestId('invite-linked-notice');
    expect(
      within(notice).getByText('تم ربط فرد جديد بفريق الرعاية بنجاح.'),
    ).toBeTruthy();
    expect(caregiversSpy).toHaveBeenCalled();

    const callsAfterReturn = statusSpy.mock.calls.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6000);
    });
    expect(statusSpy.mock.calls.length).toBe(callsAfterReturn);
  }, 20000);

  it('shows the expiry state and a way to create a new code', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.invitation = activeInvitation();
    await renderRouter('./src/app', { initialUrl: '/elder/invite' });

    expect(await screen.findByText('في كود شغال بالفعل')).toBeTruthy();

    api.invitation = { ...activeInvitation(), status: 'expired' };

    expect(
      await screen.findByText('الكود خلصت مدته', {}, { timeout: 6000 }),
    ).toBeTruthy();
    expect(screen.getByTestId('create-invitation')).toBeTruthy();
  }, 15000);
});
