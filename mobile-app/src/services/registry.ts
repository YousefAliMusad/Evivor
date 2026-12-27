import { API_BASE_URL } from '@/config';
import { ApiDeviceService } from '@/services/ApiDeviceService';
import { HttpEvivorApi, type EvivorApi } from '@/services/api/EvivorApi';
import type { DeviceService } from '@/services/DeviceService';
import { expoPushService, type PushService } from '@/services/push';
import { SessionStore } from '@/services/session/SessionStore';

export interface AppServices {
  api: EvivorApi;
  deviceService: DeviceService;
  sessionStore: SessionStore;
  push: PushService;
}

let current: AppServices | null = null;

export function createServices(overrides: Partial<AppServices> = {}): AppServices {
  const api = overrides.api ?? new HttpEvivorApi(API_BASE_URL);
  return {
    api,
    deviceService: overrides.deviceService ?? new ApiDeviceService(api),
    sessionStore: overrides.sessionStore ?? new SessionStore(),
    push: overrides.push ?? expoPushService,
  };
}

export function getServices(): AppServices {
  if (!current) {
    current = createServices();
  }
  return current;
}

export function configureServices(overrides: Partial<AppServices>): AppServices {
  current = createServices(overrides);
  return current;
}
