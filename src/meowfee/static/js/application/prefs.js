// application/prefs — this device's settings (the meowfee.* keys: views, drafts, last choices),
// through the SettingsRepository. Same shape as localStorage, so screens read as before.
import { services } from "./services.js";

export const devicePrefs = {
  getItem: (key) => services.settings.get(key),
  setItem: (key, value) => services.settings.set(key, String(value)),
  removeItem: (key) => services.settings.remove(key),
};

/** Settings for this visit only (gone when the app is closed). */
export const sessionPrefs = {
  getItem: (key) => services.session.get(key),
  setItem: (key, value) => services.session.set(key, String(value)),
  removeItem: (key) => services.session.remove(key),
};
