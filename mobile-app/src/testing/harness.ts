import { MockDeviceService } from '@/services/MockDeviceService';
import type { DeviceService } from '@/services/DeviceService';
import type { PushTokenResult } from '@/services/push';
import { configureServices } from '@/services/registry';
import {
  SessionStore,
  type KeyValueStore,
} from '@/services/session/SessionStore';
import { TEST_TOKENS, FakeEvivorApi } from '@/testing/fakeApi';
import type { Account } from '@/types/models';

export class MemoryStore implements KeyValueStore {
  readonly data = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.data.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }

  async deleteItem(key: string): Promise<void> {
    this.data.delete(key);
  }
}

export interface HarnessOptions {
  account?: Account | null;
  api?: FakeEvivorApi;
  deviceService?: DeviceService;
  seedElder?: string;
  pushResult?: PushTokenResult;
}

export async function setUpServices(options: HarnessOptions = {}) {
  const api =
    options.api ??
    new FakeEvivorApi(
      options.account ? { account: options.account } : undefined,
    );
  const deviceService = options.deviceService ?? new MockDeviceService();
  const store = new MemoryStore();
  const sessionStore = new SessionStore(store);

  if (options.account) {
    await sessionStore.save({ tokens: TEST_TOKENS, account: options.account });
  }
  if (options.seedElder) {
    await sessionStore.setSelectedElder(options.seedElder);
  }

  const push = {
    obtainToken: jest.fn(
      async (): Promise<PushTokenResult> => options.pushResult ?? { status: 'denied' },
    ),
  };
  configureServices({ api, deviceService, sessionStore, push });

  return { api, deviceService, store, sessionStore, push };
}
