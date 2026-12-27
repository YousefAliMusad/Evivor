import {
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import { activeInvitation, ELDER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

describe('elder experience', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows the safety status, device state and large SOS button', async () => {
    await setUpServices({ account: ELDER_ACCOUNT });
    await renderRouter('./src/app', { initialUrl: '/elder' });

    expect(await screen.findByText('إزيك يا فاطمة')).toBeTruthy();
    expect(screen.getByText('في تنبيه محتاج متابعة')).toBeTruthy();
    expect(screen.getByText(/السوار: EVV-DEMO-01 · متصل/)).toBeTruthy();
    expect(screen.getByTestId('elder-sos')).toBeTruthy();
  });

  it('shows three persistent Elder vital-sign cards', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.readings = [
      {
        id: 'reading-ui-test',
        recordedAt: new Date().toISOString(),
        bodyTemperatureC: 22.0,
        heartRateBpm: 81,
        spo2Percent: 97,
        source: 'device',
      },
    ];
    await renderRouter('./src/app', { initialUrl: '/elder' });

    expect(await screen.findByTestId('elder-vital-signs')).toBeTruthy();
    expect(screen.getByTestId('elder-temperature')).toBeTruthy();
    expect(screen.getByTestId('elder-heart-rate')).toBeTruthy();
    expect(screen.getByTestId('elder-spo2')).toBeTruthy();
    expect(
      within(screen.getByTestId('elder-temperature')).getByText('22.00'),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('elder-temperature')).getByText(
        'درجة حرارة المستشعر الخام',
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('elder-temperature')).getByText(
        'قراءة خام — غير معتمدة سريريًا',
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('elder-temperature')).getByText('°C'),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('elder-heart-rate')).getByText('81'),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('elder-heart-rate')).getByText('BPM'),
    ).toBeTruthy();
    expect(within(screen.getByTestId('elder-spo2')).getByText('97')).toBeTruthy();
    expect(within(screen.getByTestId('elder-spo2')).getByText('%')).toBeTruthy();
  });

  it('keeps vital cards full-width and honest when no sensor readings exist', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.readings = [];
    await renderRouter('./src/app', { initialUrl: '/elder' });

    await screen.findByTestId('elder-vital-signs');

    for (const testID of [
      'elder-temperature',
      'elder-heart-rate',
      'elder-spo2',
    ]) {
      expect(within(screen.getByTestId(testID)).getByText('غير متاح')).toBeTruthy();
    }

    expect(screen.getByTestId('elder-vital-grid').props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ flexDirection: 'column' }),
      ]),
    );
  });

  it('keeps and labels a stale raw temperature reading', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.readings = [
      {
        id: 'stale-raw-temperature',
        recordedAt: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
        bodyTemperatureC: 22,
        heartRateBpm: null,
        spo2Percent: null,
        source: 'device',
      },
    ];
    await renderRouter('./src/app', { initialUrl: '/elder' });

    const temperatureCard = await screen.findByTestId('elder-temperature');
    expect(within(temperatureCard).getByText('22.00')).toBeTruthy();
    expect(within(temperatureCard).getByText(/قديم/)).toBeTruthy();
  });

  it('shows a secure pairing form only for an unpaired Elder and clears the key after pairing', async () => {
    const { api, store } = await setUpServices({ account: ELDER_ACCOUNT });
    api.device = null;
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder' });

    expect(await screen.findByText('Connect Your EVIVor Vest')).toBeTruthy();
    expect(screen.queryByTestId('elder-device-status')).toBeNull();
    const keyField = screen.getByTestId('elder-device-api-key');
    expect(keyField.props.secureTextEntry).toBe(true);

    await user.type(screen.getByTestId('elder-device-serial'), 'EVV-REAL-01');
    await user.type(keyField, 'test-device-key');
    await user.press(screen.getByTestId('elder-device-pair'));

    expect(await screen.findByTestId('elder-device-status')).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByTestId('elder-device-api-key')).toBeNull(),
    );
    expect(
      Array.from(store.data.values()).some((value) =>
        value.includes('test-device-key'),
      ),
    ).toBe(false);
  });

  it('sends an SOS only after confirmation and offers the ambulance call', async () => {
    const openUrl = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined as never);
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder' });

    await user.press(await screen.findByTestId('elder-sos'));
    await waitFor(() => expect(screen).toHavePathname('/elder/help'));

    expect(api.sosCalls).toBe(0);
    await user.press(screen.getByTestId('sos-request'));
    expect(await screen.findByText('نبعت التنبيه دلوقتي؟')).toBeTruthy();
    expect(api.sosCalls).toBe(0);

    await user.press(screen.getByTestId('sos-confirm'));
    expect(await screen.findByText('تم إرسال طلب المساعدة')).toBeTruthy();
    expect(
      screen.getByText('اتنبّه 3 أشخاص من فريق الرعاية.'),
    ).toBeTruthy();
    expect(api.sosCalls).toBe(1);

    await user.press(screen.getByTestId('sos-call-ambulance'));
    expect(openUrl).toHaveBeenCalledWith('tel:123');
    openUrl.mockRestore();
  });

  it('lists the care team and removes a caregiver after inline confirmation', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/family' });

    expect(await screen.findByText('ليلى حداد')).toBeTruthy();
    await user.press(screen.getByTestId('remove-caregiver-cg-layla'));
    await user.press(await screen.findByTestId('confirm-remove-cg-layla'));

    expect(
      await screen.findByText(
        'تم إزالة ليلى حداد. ومبقاش عنده وصول لبياناتك.',
      ),
    ).toBeTruthy();
    expect(api.removedCaregiverIds).toEqual(['cg-layla']);
    await waitFor(() => expect(screen.queryByText('ليلى حداد')).toBeNull());
  });

  it('creates a 10-minute invitation, shows the QR and cancels it', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/invite' });

    expect(await screen.findByText('مفيش كود شغال دلوقتي')).toBeTruthy();
    await user.press(screen.getByTestId('create-invitation'));

    expect(
      await screen.findByLabelText('كود QR لربط أحد أفراد العيلة'),
    ).toBeTruthy();
    expect(screen.getByTestId('invitation-countdown')).toHaveTextContent(
      /\d+:\d{2}/,
    );
    expect(
      screen.getByText(/الكود شغال 10 دقايق وبس، وبيشتغل مرة واحدة/),
    ).toBeTruthy();

    await user.press(screen.getByTestId('cancel-invitation'));
    expect(
      await screen.findByText('اتلغى الكود، ومبقاش حد يقدر يستخدمه.'),
    ).toBeTruthy();
    expect(api.cancelCalls).toBe(1);
  });

  it('does not re-show an existing invitation and offers a fresh one', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.invitation = activeInvitation();
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/invite' });

    expect(await screen.findByText('في كود شغال بالفعل')).toBeTruthy();
    expect(screen.getByTestId('invitation-countdown')).toBeTruthy();
    expect(
      screen.queryByLabelText('كود QR لربط أحد أفراد العيلة'),
    ).toBeNull();

    await user.press(screen.getByTestId('create-invitation'));
    expect(
      await screen.findByLabelText('كود QR لربط أحد أفراد العيلة'),
    ).toBeTruthy();
  });

  it('replaces an expired invitation with a new-code action', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.invitation = activeInvitation(-60_000);
    await renderRouter('./src/app', { initialUrl: '/elder/invite' });

    expect(await screen.findByText('الكود خلصت مدته')).toBeTruthy();
    expect(screen.getByTestId('create-invitation')).toBeTruthy();
  });

  it('shows the registered health data and signs out with confirmation', async () => {
    const { store } = await setUpServices({ account: ELDER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/elder/profile' });

    expect(await screen.findByText('البنسلين')).toBeTruthy();
    await user.press(screen.getByTestId('logout-button'));
    await user.press(await screen.findByTestId('logout-confirm'));

    await waitFor(() => expect(screen).toHavePathname('/welcome'));
    expect(store.data.has('evivor.session')).toBe(false);
  });
});
