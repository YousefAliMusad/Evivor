import { fireEvent, screen, userEvent, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import type { DeviceService } from '@/services/DeviceService';
import { MockDeviceService } from '@/services/MockDeviceService';
import { DEMO_ELDER_ID } from '@/data/demoData';
import { CAREGIVER_ACCOUNT, ELDER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

const LONG_ARABIC =
  'ارتفاع ضغط الدم المزمن منذ أكثر من خمسة عشر عامًا، والسكري من النوع الثاني، وأمراض القلب التاجية، وارتفاع الكوليسترول في الدم، والتهاب المفاصل الروماتويدي، ومشاكل في الغدة الدرقية';
const LONG_ENGLISH =
  'Hypertension, Type 2 Diabetes Mellitus, Coronary Artery Disease, Hyperlipidemia, Rheumatoid Arthritis, Hypothyroidism, Chronic Kidney Disease stage 2';
const COMBINED = `${LONG_ARABIC} — ${LONG_ENGLISH}`;

function serviceWithConditions(text: string): DeviceService {
  const base = new MockDeviceService();
  return {
    getCareSnapshot: async (elderId) => {
      const snapshot = await base.getCareSnapshot(elderId);
      return {
        ...snapshot,
        profile: { ...snapshot.profile, chronicConditions: text },
      };
    },
    acknowledgeAlert: (input) => base.acknowledgeAlert(input),
  };
}

describe('long chronic condition text', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('accepts full Arabic and English conditions in the multiline registration field', async () => {
    const { api } = await setUpServices();
    const user = userEvent.setup();
    await renderRouter('./src/app', {
      initialUrl: '/auth/register?role=elder',
    });

    const input = await screen.findByTestId('register-conditions');
    expect(input).toHaveProp('multiline', true);
    expect(input.props.numberOfLines).toBeUndefined();

    await user.type(await screen.findByTestId('register-name'), 'سلمى أحمد');
    await user.type(screen.getByTestId('register-phone'), '01099997777');
    await user.type(screen.getByTestId('register-password'), 'eldpass');
    await user.type(screen.getByTestId('register-age'), '80');
    await fireEvent.changeText(input, COMBINED);
    expect(input).toHaveDisplayValue(COMBINED);

    await user.press(screen.getByTestId('register-submit'));

    await waitFor(() => expect(screen).toHavePathname('/elder'));
    expect(api.elderProfile.chronicConditions).toBe(COMBINED);
  });

  it('shows the whole text on the elder profile without truncation', async () => {
    const { api } = await setUpServices({ account: ELDER_ACCOUNT });
    api.elderProfile.chronicConditions = COMBINED;
    await renderRouter('./src/app', { initialUrl: '/elder/profile' });

    const value = await screen.findByText(COMBINED);
    expect(value.props.numberOfLines).toBeUndefined();
  });

  it('wraps the whole text on the caregiver dashboard', async () => {
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
      deviceService: serviceWithConditions(COMBINED),
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver' });

    const value = await screen.findByText(COMBINED);
    expect(value.props.numberOfLines).toBeUndefined();
  });
});
