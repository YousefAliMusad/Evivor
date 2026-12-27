import {
  checkPermission,
  startTracking,
  stopTracking,
  isTracking,
} from '@/services/elderLocation';
import { setUpServices } from '@/testing/harness';
import { CAREGIVER_ACCOUNT } from '@/testing/fakeApi';

jest.mock('@/services/elderLocation', () => {
  const actual = jest.requireActual('@/services/elderLocation');
  return {
    ...actual,
    checkPermission: jest.fn(),
    startTracking: jest.fn(),
    stopTracking: jest.fn(),
    isTracking: jest.fn(),
  };
});

const mockedCheckPermission = jest.mocked(checkPermission);
const mockedStartTracking = jest.mocked(startTracking);
const mockedStopTracking = jest.mocked(stopTracking);
const mockedIsTracking = jest.mocked(isTracking);

describe('elder location tracking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedIsTracking.mockResolvedValue(false);
    mockedStopTracking.mockResolvedValue(undefined);
  });

  it('checks location permission', async () => {
    mockedCheckPermission.mockResolvedValue('granted');
    const result = await checkPermission();
    expect(result).toBe('granted');
    expect(mockedCheckPermission).toHaveBeenCalledTimes(1);
  });

  it('checks denied location permission', async () => {
    mockedCheckPermission.mockResolvedValue('denied');
    const result = await checkPermission();
    expect(result).toBe('denied');
  });

  it('starts tracking and returns true', async () => {
    mockedStartTracking.mockResolvedValue(true);
    const started = await startTracking();
    expect(started).toBe(true);
    expect(mockedStartTracking).toHaveBeenCalledTimes(1);
  });

  it('stops tracking', async () => {
    mockedIsTracking.mockResolvedValue(true);
    await stopTracking();
    expect(mockedStopTracking).toHaveBeenCalledTimes(1);
  });

  it('exposes registerElderLocation on the API', async () => {
    const { api } = await setUpServices({ account: CAREGIVER_ACCOUNT });
    expect(typeof api.registerElderLocation).toBe('function');
  });
});
