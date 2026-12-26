// Where the iOS app keeps what proves it is signed in: the Keychain. On the web there is nothing to keep: the server's
// cookie does it, out of reach of the page's own code.
import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@capgo/capacitor-secure-storage';

export interface TokenStore {
  get(): Promise<string | undefined>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

const KEY = 'session';
const keychain: TokenStore = {
  get: async () => (await SecureStorage.get({ key: KEY, prefix: 'whitelark' })).value ?? undefined,
  // This device only: not copied to a new phone with a backup, or to other devices with iCloud.
  set: (value) =>
    SecureStorage.set({
      key: KEY,
      value,
      prefix: 'whitelark',
      accessibility: 'whenUnlockedThisDeviceOnly',
    }),
  clear: () => SecureStorage.remove({ key: KEY, prefix: 'whitelark' }),
};

/** None on the web. */
export const token: TokenStore | undefined = Capacitor.isNativePlatform() ? keychain : undefined;
