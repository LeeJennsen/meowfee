// bootstrap/main — the composition root. The only module that knows which adapter implements
// which port: it builds them, wires the use cases, runs the settings migrations, and publishes the use cases through application/services.js.
import { provide } from "../application/services.js";
import { assertPort } from "../application/ports.js";
import { makeRecordTransaction, makeTransferBetweenWallets, makeUpdateOrDeleteTransaction } from "../application/finance/transactions.js";
import { makeSettleRecurringBill } from "../application/finance/settleRecurringBill.js";
import { getSafeToSpend } from "../application/finance/getSafeToSpend.js";
import { makeBackup } from "../application/data/backup.js";
import { makeMigratePrefs } from "../application/settings/migratePrefs.js";
import { restTransactions } from "../adapters/persistence/transactions.js";
import { restRecurring } from "../adapters/persistence/recurring.js";
import { restBackup } from "../adapters/persistence/backup.js";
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
  const settings = assertPort("SettingsRepository", localSettings());
  const transactions = assertPort("TransactionRepository", restTransactions({ baseCurrency: () => store.baseCurrency || defaultCurrency() }));
  const recurring = assertPort("RecurringRepository", restRecurring());
  const backup = assertPort("BackupRepository", restBackup());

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
    },
    data: makeBackup({ backup, files, clock }),
    settings: { migratePrefs: makeMigratePrefs({ settings, clock, logger }) },
    device: { haptics, clipboard, security, notifications, clock },
    // After sign-in: send saves made offline (the server needs the session for them).
    sync: { start: startOutbox },
  });
  return wired;
}
