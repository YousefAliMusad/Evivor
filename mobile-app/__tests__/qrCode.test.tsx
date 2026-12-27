import { render, screen } from '@testing-library/react-native';

import { QrCode } from '@/components/QrCode';

describe('QrCode', () => {
  it('pins the frame and rows to LTR so the matrix never mirrors under forced RTL', async () => {
    await render(<QrCode value="evivor://pair?code=ABC123" />);

    expect(screen.getByTestId('qr-code-frame')).toHaveStyle({ direction: 'ltr' });
    expect(screen.getByTestId('qr-code-matrix')).toHaveStyle({ direction: 'ltr' });

    const rows = screen.getAllByTestId('qr-code-row');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toHaveStyle({ direction: 'ltr', flexDirection: 'row' });
    }
  });
});
