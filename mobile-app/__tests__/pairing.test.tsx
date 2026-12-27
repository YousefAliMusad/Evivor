import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { useCameraPermissions } from 'expo-camera';
import { renderRouter } from 'expo-router/testing-library';

import { DEMO_ELDER_ID } from '@/data/demoData';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

function permission(granted: boolean) {
  return {
    granted,
    canAskAgain: true,
    status: granted ? 'granted' : 'undetermined',
    expires: 'never',
  };
}

describe('caregiver pairing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('links an elder with the manual code and shows the success screen', async () => {
    const { api } = await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver/add/code' });

    await user.type(await screen.findByTestId('pairing-code'), 'abcd2345');
    expect(screen.getByTestId('pairing-code')).toHaveDisplayValue('ABCD2345');
    await user.press(screen.getByTestId('pairing-submit'));

    expect(await screen.findByText('تم الربط بنجاح')).toBeTruthy();
    expect(screen.getByText(/محمود علي/)).toBeTruthy();
    expect(api.redeemInputs).toEqual([{ code: 'ABCD2345' }]);
  });

  it('rejects an invalid manual code and allows a retry', async () => {
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver/add/code' });

    await user.type(await screen.findByTestId('pairing-code'), 'ABCD9999');
    await user.press(screen.getByTestId('pairing-submit'));

    expect(
      await screen.findByText('الرمز ده مش صحيح. راجعه وجرّب تاني.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('pairing-submit')).toBeNull();

    await user.press(screen.getByText('جرّب تاني'));
    expect(
      screen.queryByText('الرمز ده مش صحيح. راجعه وجرّب تاني.'),
    ).toBeNull();
  });

  it('does not touch the camera when the code screen opens', async () => {
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver/add/code' });

    expect(await screen.findByTestId('pairing-code')).toBeTruthy();
    expect(useCameraPermissions).not.toHaveBeenCalled();
  });

  it('asks for camera permission only once the scanner is opened', async () => {
    const requestPermission = jest.fn(async () => permission(true));
    jest
      .mocked(useCameraPermissions)
      .mockReturnValue([permission(false), requestPermission] as never);

    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver/add/scan' });

    expect(await screen.findByText('محتاجين إذن الكاميرا')).toBeTruthy();
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it('redeems a scanned QR token once and guards against double scans', async () => {
    jest
      .mocked(useCameraPermissions)
      .mockReturnValue([permission(true), jest.fn()] as never);

    const { api } = await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver/add/scan' });

    const camera = await screen.findByTestId('qr-camera');
    fireEvent(camera, 'barcodeScanned', { data: 'pair-token-abc' });
    fireEvent(camera, 'barcodeScanned', { data: 'pair-token-abc' });

    expect(await screen.findByText('تم الربط بنجاح')).toBeTruthy();
    expect(api.redeemInputs).toEqual([{ token: 'pair-token-abc' }]);
  });
});
