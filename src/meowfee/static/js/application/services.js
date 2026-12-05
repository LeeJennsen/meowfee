// application/services — the wired use cases, filled in once by bootstrap/main.js.
// Screens import `services` from here (never an adapter, never bootstrap), so swapping how
// something is stored or which native plugin does it only touches adapters/ and bootstrap/.

/**
 * @type {{
 *   finance: { recordTransaction: Function, transferBetweenWallets: Function,
 *     updateOrDeleteTransaction: { update: Function, remove: Function }, settleRecurringBill: Function,
 *     getSafeToSpend: Function, canIAfford: Function, editTransaction?: Function },
 *   data: { exportJson: Function, exportCsv: Function, prepareImport: Function },
 *   life: { toggleDailyRoutine: Function }, today: { getTodayBriefing: Function },
 *   items: ReturnType<typeof import("./items.js").makeItems>,
 *   remote: import("./ports.js").RemotePort,
 *   settings: { migratePrefs: Function, get: (k: string) => string|null, set: (k: string, v: string) => void, remove: (k: string) => void },
 *   session: { get: (k: string) => string|null, set: (k: string, v: string) => void, remove: (k: string) => void },
 *   device: { haptics: import("./ports.js").HapticsPort, clipboard: import("./ports.js").ClipboardPort,
 *     security: import("./ports.js").SecurityPort, notifications: import("./ports.js").NotificationPort,
 *     clock: import("./ports.js").ClockPort, native: import("./ports.js").NativeAppPort,
 *     permissions: import("./ports.js").PermissionsPort, push: import("./ports.js").PushPort },
 *   sync: { start: () => void },
 * }}
 */
export const services = /** @type {any} */ ({});

export function provide(wired) {
  Object.assign(services, wired);
  return services;
}
