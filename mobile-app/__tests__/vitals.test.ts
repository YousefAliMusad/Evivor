import { isMeasuredTemperature } from '@/utils/vitals';

describe('raw DS18B20 temperature validity', () => {
  it.each([-55, 0, 22, 36.75, 125])(
    'accepts the physical DS18B20 reading %s C',
    (value) => {
      expect(isMeasuredTemperature(value)).toBe(true);
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -55.01, 125.01])(
    'rejects invalid raw value %s',
    (value) => {
      expect(isMeasuredTemperature(value)).toBe(false);
    },
  );
});
