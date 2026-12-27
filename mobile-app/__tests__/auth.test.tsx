import { screen, userEvent, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import {
  CAREGIVER_ACCOUNT,
  ELDER_ACCOUNT,
  TEST_PASSWORD,
} from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

describe('authentication flows', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('signs a caregiver in and persists the session', async () => {
    const { store, api } = await setUpServices();
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/auth/login?role=caregiver' });

    await user.type(await screen.findByTestId('login-phone'), '01001422310');
    await user.type(screen.getByTestId('login-password'), TEST_PASSWORD);
    await user.press(screen.getByTestId('login-submit'));

    await waitFor(() => expect(screen).toHavePathname('/caregiver'));
    expect(api.loginCalls).toEqual(['01001422310']);
    const stored = store.data.get('evivor.session');
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored ?? '{}')).toMatchObject({
      tokens: { accessToken: 'access-token', refreshToken: 'refresh-token' },
      account: { id: CAREGIVER_ACCOUNT.id, role: 'caregiver' },
    });
  });

  it('shows an Arabic error for wrong credentials', async () => {
    await setUpServices();
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/auth/login?role=caregiver' });

    await user.type(await screen.findByTestId('login-phone'), '01001422310');
    await user.type(screen.getByTestId('login-password'), 'wrong-password');
    await user.press(screen.getByTestId('login-submit'));

    expect(
      await screen.findByText('رقم الموبايل أو كلمة السر مش مظبوطين.'),
    ).toBeTruthy();
    expect(screen).toHavePathname('/auth/login');
  });

  it('registers a new caregiver account', async () => {
    const { store } = await setUpServices();
    const user = userEvent.setup();
    await renderRouter('./src/app', {
      initialUrl: '/auth/register?role=caregiver',
    });

    await user.type(await screen.findByTestId('register-name'), 'ياسمين فتحي');
    await user.type(screen.getByTestId('register-phone'), '01099998888');
    await user.type(screen.getByTestId('register-password'), 'strongpass1');
    await user.press(screen.getByTestId('register-submit'));

    await waitFor(() => expect(screen).toHavePathname('/caregiver'));
    const stored = store.data.get('evivor.session') ?? '{}';
    expect(JSON.parse(stored)).toMatchObject({
      account: { role: 'caregiver', fullName: 'ياسمين فتحي' },
    });
  });

  it('registers an elder account with health details', async () => {
    const { store } = await setUpServices();
    const user = userEvent.setup();
    await renderRouter('./src/app', {
      initialUrl: '/auth/register?role=elder',
    });

    await user.type(await screen.findByTestId('register-name'), 'سلمى أحمد');
    await user.type(screen.getByTestId('register-phone'), '01099997777');
    await user.type(screen.getByTestId('register-password'), 'eldpass');
    await user.type(screen.getByTestId('register-age'), '80');
    await user.press(screen.getByTestId('register-submit'));

    await waitFor(() => expect(screen).toHavePathname('/elder'));
    expect(await screen.findByText('إزيك يا سلمى')).toBeTruthy();
    const stored = store.data.get('evivor.session') ?? '{}';
    expect(JSON.parse(stored)).toMatchObject({
      account: { role: 'elder', fullName: 'سلمى أحمد' },
    });
  });

  it('signs out from caregiver settings and clears the stored session', async () => {
    const { store } = await setUpServices({ account: CAREGIVER_ACCOUNT });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver/settings' });

    await user.press(await screen.findByTestId('logout-button'));

    await waitFor(() => expect(screen).toHavePathname('/welcome'));
    expect(await screen.findByText('إنت مين هنا؟')).toBeTruthy();
    expect(store.data.has('evivor.session')).toBe(false);
    expect(store.data.has('evivor.selectedElder')).toBe(false);
  });

  it('restores a stored elder session straight into the elder experience', async () => {
    await setUpServices({ account: ELDER_ACCOUNT });
    await renderRouter('./src/app', { initialUrl: '/' });

    await waitFor(() => expect(screen).toHavePathname('/elder'));
    expect(await screen.findByText('إزيك يا فاطمة')).toBeTruthy();
    expect(screen.getByTestId('elder-sos')).toBeTruthy();
  });
});
