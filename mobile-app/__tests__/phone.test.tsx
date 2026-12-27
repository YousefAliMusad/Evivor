import { render, screen } from '@testing-library/react-native';

import { PhoneNumber } from '@/components/PhoneNumber';
import { formatPhone } from '@/utils/format';

describe('phone number formatting', () => {
  it('preserves the stored +20 country code with readable spacing', () => {
    expect(formatPhone('+201001455200')).toBe('+20 100 145 5200');
    expect(formatPhone('+20 100 145 5200')).toBe('+20 100 145 5200');
  });

  it('formats local Egyptian numbers without changing their digits', () => {
    expect(formatPhone('01001455200')).toBe('0100 145 5200');
    expect(formatPhone('0100 145 5200')).toBe('0100 145 5200');
  });

  it('leaves other international numbers exactly as stored', () => {
    expect(formatPhone('+966501234567')).toBe('+966501234567');
    expect(formatPhone('+971 50 123 4567')).toBe('+971 50 123 4567');
  });
});

describe('PhoneNumber', () => {
  it('renders an Egyptian number in a forced-LTR text run', async () => {
    await render(<PhoneNumber phone="+201001455200" />);

    const node = screen.getByLabelText('رقم الموبايل +20 100 145 5200');
    expect(node).toHaveTextContent(/\+20 100 145 5200/);
    expect(node).toHaveStyle({ writingDirection: 'ltr', textAlign: 'left' });
  });

  it('renders an international number in the same LTR direction', async () => {
    await render(<PhoneNumber phone="+966501234567" />);

    const node = screen.getByLabelText('رقم الموبايل +966501234567');
    expect(node).toHaveTextContent(/\+966501234567/);
    expect(node).toHaveStyle({ writingDirection: 'ltr' });
  });
});
