// application/settings/migratePrefs — bring saved settings up to the current version at start-up.
// A snapshot of every setting is written before anything changes (meowfee.backup.v<old>), the
// newest two snapshots are kept, and a failed step leaves the settings exactly as they were.
import { migrate, MIGRATIONS, BACKUP_PREFIX, backupsToPrune, versionOf } from "../../domain/prefs/migrations.js";

/**
 * @param {{ settings: import("../ports.js").SettingsRepository, clock: import("../ports.js").ClockPort,
 *   logger?: import("../ports.js").LoggerPort }} ports
 */
export function makeMigratePrefs({ settings, clock, logger }, steps = MIGRATIONS) {
  return function migratePrefs() {
    const all = settings.readAll();
    const prefs = Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith(BACKUP_PREFIX)));
    const from = versionOf(prefs);
    const target = Math.max(from, ...steps.map((s) => s.to));
    if (from >= target) return { from, to: from, ran: [] };
    // 1. snapshot first
    settings.set(`${BACKUP_PREFIX}${from}`, JSON.stringify({ at: clock.now(), version: from, prefs }));
    for (const k of backupsToPrune(Object.keys(settings.readAll()))) settings.remove(k);
    // 2. migrate in memory; only write when every step succeeded
    let result;
    try { result = migrate(prefs, steps); } catch (e) {
      logger?.error("prefs.migrate.failed", e);
      return { from, to: from, ran: [], error: e };
    }
    settings.writeAll(result.prefs);
    logger?.info("prefs.migrated", { from: result.from, to: result.to, steps: result.ran.length });
    return result;
  };
}


/** For the sidebar: groups saved before the current sections, read the same way the migration rewrites them. */
export { migrateOpenGroups } from "../../domain/prefs/migrations.js";
