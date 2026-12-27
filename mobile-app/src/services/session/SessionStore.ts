import * as SecureStore from 'expo-secure-store';

import type { TokenPair } from '@/services/api/ApiClient';
import type { Account } from '@/types/models';

export interface StoredSession {
  tokens: TokenPair;
  account: Account;
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export const secureKeyValueStore: KeyValueStore = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};

const SESSION_KEY = 'evivor.session';
const SELECTED_ELDER_KEY = 'evivor.selectedElder';
const PUSH_TOKEN_KEY = 'evivor.pushToken';

function isStoredSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<StoredSession>;
  return (
    typeof candidate.tokens?.accessToken === 'string' &&
    typeof candidate.tokens.refreshToken === 'string' &&
    typeof candidate.account?.id === 'string' &&
    (candidate.account.role === 'caregiver' ||
      candidate.account.role === 'elder')
  );
}

// Only tokens and the public account summary are persisted; passwords never leave the form.
export class SessionStore {
  constructor(private readonly store: KeyValueStore = secureKeyValueStore) {}

  async load(): Promise<StoredSession | null> {
    const raw = await this.store.getItem(SESSION_KEY);
    if (!raw) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return isStoredSession(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async save(session: StoredSession): Promise<void> {
    await this.store.setItem(SESSION_KEY, JSON.stringify(session));
  }

  async clear(): Promise<void> {
    await Promise.all([
      this.store.deleteItem(SESSION_KEY),
      this.store.deleteItem(SELECTED_ELDER_KEY),
    ]);
  }

  getSelectedElder(): Promise<string | null> {
    return this.store.getItem(SELECTED_ELDER_KEY);
  }

  async setSelectedElder(elderId: string): Promise<void> {
    await this.store.setItem(SELECTED_ELDER_KEY, elderId);
  }

  getPushToken(): Promise<string | null> {
    return this.store.getItem(PUSH_TOKEN_KEY);
  }

  async setPushToken(token: string | null): Promise<void> {
    if (token) {
      await this.store.setItem(PUSH_TOKEN_KEY, token);
    } else {
      await this.store.deleteItem(PUSH_TOKEN_KEY);
    }
  }
}
