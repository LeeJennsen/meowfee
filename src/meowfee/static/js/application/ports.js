// application/ports — what the use cases need from the outside world. Adapters implement
// these (adapters/*); bootstrap/main.js picks the implementations and hands them in.
// Use cases never import an adapter: they receive ports as arguments.
//
// Plain JS with JSDoc types. `PORTS` lists each port's methods so tests and the composition
// root can check an implementation is complete (assertPort).

/**
 * @typedef {import("../domain/money.js").Money} Money
 * @typedef {{ id?: any, type: "expense"|"income"|"transfer"|"settle", amount: Money, date: string,
 *   wallet?: number|null, toWallet?: number|null, category?: string|null, title?: string|null,
 *   split?: "mine"|"shared"|"for_partner"|null, tags?: string[], ref?: string, pending?: boolean,
 *   extra?: Object<string, any> }} Transaction   extra: fields this layer doesn't model, kept as they are
 *
 * @typedef {Object} TransactionRepository
 * @property {(t: Transaction) => Promise<Transaction>} create   idempotent on t.ref; works offline (queued)
 * @property {(id: any, changes: Partial<Transaction>) => Promise<Transaction>} update   only the given fields change
 * @property {(id: any) => Promise<Transaction|null>} remove     returns what was removed (for undo)
 * @property {(t: Transaction) => Promise<Transaction>} restore  re-create a removed one
 * @property {() => Promise<Transaction[]>} list                 newest first
 *
 * @typedef {Object} ItemRepository   any kind of item (calendar events, habits, water, notes…)
 * @property {(kind: string, opts?: { force?: boolean }) => Promise<Object[]>} list   newest first; cached after the first load
 * @property {(kind: string) => Object[]|null} cached
 * @property {(kind: string, data: Object) => Promise<Object>} create
 * @property {(kind: string, id: any, data: Object) => Promise<Object>} update   only the given fields change
 * @property {(kind: string, id: any) => Promise<Object|null>} remove            returns what was removed
 * @property {(kind: string, old: Object) => Promise<Object>} restore            re-create a removed one
 *
 * @typedef {Object} RemotePort   the server, for requests no specific port covers yet
 * @property {(path: string, opts?: { method?: string, body?: any, quiet?: boolean, swr?: boolean, ttl?: number, signal?: AbortSignal }) => Promise<any>} request
 * @property {(path: string, body: FormData|Blob, opts?: { onProgress?: (loaded: number, total: number) => void, onUploaded?: () => void, headers?: Object<string,string> }) => Promise<any>} upload
 * @property {(path: string, opts?: { cache?: string }) => Promise<Blob>} blob   a file from the server (view-once media)
 * @property {(msg: Object, opts?: { queueIfDown?: boolean }) => void} live   a message on the live connection
 * @property {(path: string, body: Object) => void} beacon   a small POST that survives the page closing
 *
 * @typedef {Object} RecurringRepository
 * @property {(id: any) => Promise<{ posted: any[], was: Object }>} settle    record this occurrence and move to the next date (server-side, once); `was` is the schedule before
 * @property {(id: any, was: Object, postedIds: any[]) => Promise<void>} unsettle    undo a settle: remove what it posted, put the schedule back
 *
 * @typedef {Object} BackupRepository
 * @property {() => Promise<Object>} exportAll
 * @property {(data: Object, opts: { dryRun: boolean }) => Promise<{ total: Object<string,number>, kinds: Object, problems: string[] }>} importAll
 * @property {() => string} csvUrl
 *
 * @typedef {Object} SettingsRepository  device settings (the meowfee.* keys)
 * @property {(key: string) => string|null} get
 * @property {() => Object<string,string>} readAll
 * @property {(prefs: Object<string,string>) => void} writeAll   replaces every meowfee.* key (backups excepted)
 * @property {(key: string, value: string) => void} set
 * @property {(key: string) => void} remove
 *
 * @typedef {Object} ClockPort
 * @property {() => number} now        epoch ms
 * @property {() => string} today      local day key
 * @property {() => number} hour       local hour 0–23
 *
 * @typedef {Object} HapticsPort
 * @property {() => void} impactLight
 * @property {() => void} impactMedium
 * @property {() => void} notifySuccess
 *
 * @typedef {Object} NotificationPort
 * @property {(n: { id: number, title: string, body: string, at: number }) => Promise<void>} schedule
 * @property {(base: number, list: Object[], opts?: { ask?: boolean }) => Promise<boolean>} syncLocal   the phone's scheduled ones of a kind become exactly `list`
 * @property {(fn: (actionId: string, extra: Object) => void) => void} onAction   the buttons on them (Snooze, Taken…), and plain taps
 * @property {(ids: number[]) => Promise<void>} cancel
 * @property {() => Promise<boolean>} requestPermission
 *
 * @typedef {Object} NativeAppPort   the Android app around the web app (no-ops in a browser)
 * @property {(hooks: Object) => void} init   Back button, status bar, keyboard, links, updates, permission guards
 * @property {(partnerName: string) => void} syncLive
 * @property {() => void} syncPets
 * @property {() => Promise<void>} checkUpdate
 * @property {(url: string) => void} openExternal
 * @property {(fn: () => void) => void} onResume
 * @property {() => Object|null} live   the always-on status / screen pets service, if this build has it
 *
 * @typedef {Object} PushPort   notifications from the server (Web Push / Firebase in the app)
 * @property {() => boolean} supported
 * @property {() => boolean} on
 * @property {() => Promise<void>} enable
 * @property {() => Promise<void>} disable
 * @property {() => Promise<void>} resumeNative
 *
 * @typedef {Object} PermissionsPort
 * @property {() => boolean} available
 * @property {() => Promise<Object|null>} state
 * @property {(names: string[]) => Promise<Object|null>} ask
 * @property {() => void} openSettings
 * @property {(url: string, token: string) => Promise<Object|null>} captureSetup  saves Auto-Sync's link on
 *   this phone and opens notification access; the states after (null when this app can't)
 * @property {() => Promise<{ok: boolean, status: number}|null>} captureTest  a test alert from this phone
 *
 * @typedef {Object} FilePort
 * @property {(name: string, data: Object) => Promise<void>} saveJson
 * @property {(url: string, name: string) => Promise<void>} download
 * @property {(accept: string) => Promise<string|null>} pickText    the chosen file's text, or null if cancelled
 *
 * @typedef {Object} ClipboardPort
 * @property {() => Promise<string>} readText
 * @property {(text: string) => Promise<void>} writeText
 *
 * @typedef {Object} SecurityPort
 * @property {(fn: (hidden: boolean) => void) => () => void} onBackground   called when the app is hidden / shown
 * @property {() => boolean} isLocked
 *
 * @typedef {Object} IdGeneratorPort
 * @property {() => string} newId   URL-safe, 8–40 characters
 *
 * @typedef {Object} LoggerPort   never receives amounts, notes or tokens (the adapter redacts anyway)
 * @property {(event: string, data?: Object) => void} info
 * @property {(event: string, error?: any) => void} error
 */

export const PORTS = {
  TransactionRepository: ["create", "update", "remove", "restore", "list"],
  RecurringRepository: ["settle", "unsettle"],
  BackupRepository: ["exportAll", "importAll", "csvUrl"],
  ItemRepository: ["list", "cached", "create", "update", "remove", "restore"],
  RemotePort: ["request", "upload", "blob", "live", "beacon"],
  SettingsRepository: ["get", "readAll", "writeAll", "set", "remove"],
  ClockPort: ["now", "today", "hour"],
  HapticsPort: ["impactLight", "impactMedium", "notifySuccess"],
  NotificationPort: ["schedule", "syncLocal", "onAction", "cancel", "requestPermission"],
  NativeAppPort: ["init", "syncLive", "syncPets", "checkUpdate", "openExternal", "onResume", "live"],
  PermissionsPort: ["available", "state", "ask", "openSettings", "captureSetup", "captureTest"],
  PushPort: ["supported", "on", "enable", "disable", "resumeNative"],
  FilePort: ["saveJson", "download", "pickText"],
  ClipboardPort: ["readText", "writeText"],
  SecurityPort: ["onBackground", "isLocked"],
  IdGeneratorPort: ["newId"],
  LoggerPort: ["info", "error"],
};

/** Throws when `impl` is missing a method of the port. */
export function assertPort(name, impl) {
  const missing = (PORTS[name] || []).filter((m) => typeof impl?.[m] !== "function");
  if (missing.length) throw new TypeError(`${name} is missing ${missing.join(", ")}`);
  return impl;
}
