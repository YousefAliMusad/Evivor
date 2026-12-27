import { screen, userEvent, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { DEMO_ELDER_ID } from '@/data/demoData';
import type { DeviceService } from '@/services/DeviceService';
import { MockDeviceService } from '@/services/MockDeviceService';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';
import { setUpServices } from '@/testing/harness';

function liveService(): DeviceService {
  const demo = new MockDeviceService();
  return {
    async getCareSnapshot(elderId) {
      const snapshot = await demo.getCareSnapshot(elderId);
      return {
        ...snapshot,
        isDemo: false,
        readings: snapshot.readings.map((reading) => ({ ...reading, source: 'device' })),
        latestReading: snapshot.latestReading
          ? { ...snapshot.latestReading, source: 'device' }
          : null,
        alerts: snapshot.alerts.map((alert) => ({ ...alert, source: 'device' })),
      };
    },
    acknowledgeAlert: (input) => demo.acknowledgeAlert(input),
  };
}

describe('EVIVor caregiver app', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
    });
  });

  it('renders the dashboard with demo data clearly labelled in Arabic', async () => {
    await renderRouter('./src/app', { initialUrl: '/' });

    expect(await screen.findByText('فاطمة الحسن')).toBeTruthy();
    expect(screen.getAllByText('متصل').length).toBeGreaterThan(0);
    expect(screen.getByText('النبض')).toBeTruthy();
    expect(
      screen.getByText(/كل القراءات والتنبيهات هنا محاكاة/),
    ).toBeTruthy();
    expect(screen.getAllByText('بيانات تجريبية').length).toBeGreaterThan(0);
  });

  it('shows no demo labels when the service reports live data', async () => {
    const user = userEvent.setup();
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
      deviceService: liveService(),
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver/alerts' });
    expect(await screen.findByText('سقوط محتمل')).toBeTruthy();
    expect(screen.queryByText('بيانات تجريبية')).toBeNull();
    expect(screen.queryByText(/محاكاة/)).toBeNull();

    await user.press(screen.getByTestId('tab-history'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/history'));
    expect(await screen.findByText('تطور آخر 12 ساعة')).toBeTruthy();
    expect(screen.queryByText(/القراءات اللي هنا تجريبية/)).toBeNull();

    await user.press(screen.getByTestId('tab-settings'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/settings'));
    expect(await screen.findByText('EVIVor Pico 2 W')).toBeTruthy();
    expect(screen.queryByText(/عيّنة تجريبية/)).toBeNull();
  });

  it('announces demo readings as demo in the vital accessibility labels', async () => {
    await renderRouter('./src/app', { initialUrl: '/caregiver' });

    expect(
      await screen.findByLabelText(/^النبض \d+\. قراءة تجريبية\.$/),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(/^نسبة الأكسجين \d+ في المية\. قراءة تجريبية\.$/),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^حرارة المستشعر الخام \d+\.\d{2} درجة مئوية\. قراءة تجريبية\.$/,
      ),
    ).toBeTruthy();
  });

  it('does not call live readings demo in the vital accessibility labels', async () => {
    await setUpServices({
      account: CAREGIVER_ACCOUNT,
      seedElder: DEMO_ELDER_ID,
      deviceService: liveService(),
    });
    await renderRouter('./src/app', { initialUrl: '/caregiver' });

    expect(await screen.findByLabelText(/^النبض \d+\.$/)).toBeTruthy();
    expect(
      screen.getByLabelText(/^نسبة الأكسجين \d+ في المية\.$/),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(/^حرارة المستشعر الخام \d+\.\d{2} درجة مئوية\.$/),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/قراءة تجريبية/)).toBeNull();
  });

  it('navigates across all four caregiver tabs', async () => {
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver' });
    await screen.findByText('فاطمة الحسن');

    await user.press(screen.getByTestId('tab-alerts'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/alerts'));
    expect(await screen.findByText('سقوط محتمل')).toBeTruthy();
    expect(screen.getByText('طلب مساعدة')).toBeTruthy();
    expect(screen.getByText('السوار مش متصل')).toBeTruthy();

    await user.press(screen.getByTestId('tab-history'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/history'));
    expect(await screen.findByText('تطور آخر 12 ساعة')).toBeTruthy();

    await user.press(screen.getByTestId('tab-settings'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/settings'));
    expect(await screen.findByText('EVIVor Pico 2 W')).toBeTruthy();
    expect(screen.getByText('ليلى حداد')).toBeTruthy();
    expect(screen.getByText(/\+20 100 145 5200/)).toBeTruthy();

    await user.press(screen.getByTestId('tab-dashboard'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver'));
    expect(await screen.findByText('فاطمة الحسن')).toBeTruthy();
  });

  it('acknowledges the active alert and clears the dashboard warning', async () => {
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver/alerts' });

    const acknowledgeButton = await screen.findByTestId(
      'acknowledge-alert-fall-01',
    );
    await user.press(acknowledgeButton);

    await waitFor(() =>
      expect(
        screen.queryByTestId('acknowledge-alert-fall-01'),
      ).toBeNull(),
    );
    expect(
      screen.getAllByText(/اتشاف بواسطة أمينة الحسن/).length,
    ).toBeGreaterThanOrEqual(2);

    await user.press(screen.getByTestId('tab-dashboard'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver'));
    expect(await screen.findByText('كل حاجة تمام')).toBeTruthy();
  });

  it('switches the history metric between the three vitals', async () => {
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver/history' });
    expect(await screen.findByText('تطور آخر 12 ساعة')).toBeTruthy();

    await user.press(screen.getByTestId('metric-spo2'));
    expect(await screen.findByText('نسبة الأكسجين')).toBeTruthy();

    await user.press(screen.getByTestId('metric-temperature'));
    expect(await screen.findByText('حرارة المستشعر الخام')).toBeTruthy();
  });

  it('opens the elder switcher and continues into the pairing flow', async () => {
    const user = userEvent.setup();
    await renderRouter('./src/app', { initialUrl: '/caregiver' });
    await screen.findByText('فاطمة الحسن');

    await user.press(screen.getByTestId('elder-switcher'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/elders'));
    expect(await screen.findByText('اللي بتتابعهم')).toBeTruthy();

    await user.press(screen.getByText('إضافة شخص'));
    await waitFor(() => expect(screen).toHavePathname('/caregiver/add'));
    expect(await screen.findByText('امسح كود QR')).toBeTruthy();
  });
});
