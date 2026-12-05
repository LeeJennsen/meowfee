// bootstrap/main — the composition root. The only module that knows which adapter implements
// which port: it builds them, wires the use cases, runs the settings migrations, and publishes the use cases through application/services.js.
import { provide } from "../application/services.js";
import { assertPort } from "../application/ports.js";
import { makeRecordTransaction, makeTransferBetweenWallets, makeUpdateOrDeleteTransaction } from "../application/finance/transactions.js";
import { makeSettleRecurringBill } from "../application/finance/settleRecurringBill.js";
import { getSafeToSpend } from "../application/finance/getSafeToSpend.js";
import { canIAfford } from "../application/finance/canIAfford.js";
import { getFinancialCommandCenter } from "../application/finance/commandCenter.js";
import { getMonthOverview } from "../application/finance/monthOverview.js";
import { makeGetLedger, makeGetFinancialInsights } from "../application/finance/ledger.js";
import { makeBackup } from "../application/data/backup.js";
import { makeMigratePrefs } from "../application/settings/migratePrefs.js";
import { restTransactions } from "../adapters/persistence/transactions.js";
import { restRecurring } from "../adapters/persistence/recurring.js";
import { restBackup } from "../adapters/persistence/backup.js";
import { restItems, restRemote } from "../adapters/persistence/items.js";
import { makeItems } from "../application/items.js";
import { makeToggleDailyRoutine } from "../application/life/toggleDailyRoutine.js";
import { getTodayBriefing } from "../application/today/getTodayBriefing.js";
import { localSettings } from "../adapters/persistence/settings.js";
import { startOutbox } from "../adapters/persistence/outbox.js";
import { systemClock } from "../adapters/system/clock.js";
import { cryptoIds } from "../adapters/system/ids.js";
import { redactedLogger } from "../adapters/system/logger.js";
import { nativeHaptics } from "../adapters/native/haptics.js";
import { browserFiles } from "../adapters/native/files.js";
import { browserClipboard } from "../adapters/native/clipboard.js";
import { browserSecurity } from "../adapters/native/security.js";
import { nativeNotifications } from "../adapters/native/notifications.js";
import { nativeApp } from "../adapters/native/app.js";
import { nativePermissions } from "../adapters/native/permissions.js";
import { nativePushPort } from "../adapters/native/push.js";
import { store } from "../core/store.js";
import { defaultCurrency } from "../core/format.js";

let wired = null;

/** Build everything once. Safe to call again (returns the same services). */
export function bootstrap() {
  if (wired) return wired;
  const clock = assertPort("ClockPort", systemClock());
  const ids = assertPort("IdGeneratorPort", cryptoIds());
  const logger = assertPort("LoggerPort", redactedLogger());
  const haptics = assertPort("HapticsPort", nativeHaptics());
  const files = assertPort("FilePort", browserFiles());
  const clipboard = assertPort("ClipboardPort", browserClipboard());
  const security = assertPort("SecurityPort", browserSecurity());
  const notifications = assertPort("NotificationPort", nativeNotifications());
  const native = assertPort("NativeAppPort", nativeApp());
  const permissions = assertPort("PermissionsPort", nativePermissions());
  const push = assertPort("PushPort", nativePushPort());
  const settings = assertPort("SettingsRepository", localSettings());
  const session = assertPort("SettingsRepository", localSettings(globalThis.sessionStorage));
  const transactions = assertPort("TransactionRepository", restTransactions({ baseCurrency: () => store.baseCurrency || defaultCurrency() }));
  const recurring = assertPort("RecurringRepository", restRecurring());
  const backup = assertPort("BackupRepository", restBackup());
  const items = assertPort("ItemRepository", restItems());
  const remote = assertPort("RemotePort", restRemote());

  // Settings first: everything after reads them.
  try { makeMigratePrefs({ settings, clock, logger })(); } catch (e) { logger.error("prefs.migrate.crashed", e); }
  const finance = { transactions, clock, ids, haptics };
  wired = provide({
    finance: {
      recordTransaction: makeRecordTransaction(finance),
      transferBetweenWallets: makeTransferBetweenWallets(finance),
      updateOrDeleteTransaction: makeUpdateOrDeleteTransaction(finance),
      settleRecurringBill: makeSettleRecurringBill({ recurring, haptics }),
      getSafeToSpend,
      canIAfford,
      getFinancialCommandCenter,
      getMonthOverview,
      getLedger: makeGetLedger({ transactions }),
      getFinancialInsights: makeGetFinancialInsights({ transactions }),
    },
    items: makeItems({ items, haptics }),
    life: { toggleDailyRoutine: makeToggleDailyRoutine({ items, clock, haptics }) },
    today: { getTodayBriefing },
    remote,
    session: { get: session.get, set: session.set, remove: session.remove },
    data: makeBackup({ backup, files, clock }),
    settings: { migratePrefs: makeMigratePrefs({ settings, clock, logger }), get: settings.get, set: settings.set, remove: settings.remove },
    device: { haptics, clipboard, security, notifications, clock, native, permissions, push },
    // After sign-in: send saves made offline (the server needs the session for them).
    sync: { start: startOutbox },
  });
  return wired;
}
