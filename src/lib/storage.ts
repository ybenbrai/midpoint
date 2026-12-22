import { Preferences } from '@capacitor/preferences';

/** Native key-value storage on iOS and Android, localStorage on the web. */
export const storage = {
  getItem: async (key: string) => (await Preferences.get({ key })).value,
  setItem: (key: string, value: string) => Preferences.set({ key, value }),
  removeItem: (key: string) => Preferences.remove({ key }),
};
