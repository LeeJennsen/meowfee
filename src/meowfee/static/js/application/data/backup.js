// application/data/backup — ExportOrImportBackup: download everything as JSON, transactions as
// CSV, and restore from a JSON file (always counted first, then confirmed, never overwriting
// anything newer: the server's rules, see services/backup.py).

export class BackupError extends Error {}

/**
 * @param {{ backup: import("../ports.js").BackupRepository, files: import("../ports.js").FilePort,
 *   clock: import("../ports.js").ClockPort }} ports
 */
export function makeBackup({ backup, files, clock }) {
  return {
    async exportJson() {
      const data = await backup.exportAll();
      await files.saveJson(`meowfee-backup-${clock.today()}.json`, data);
      return { items: (data.items || []).length };
    },
    exportCsv: () => files.download(backup.csvUrl(), `meowfee-transactions-${clock.today()}.csv`),
    /**
     * Pick a file and count what it would restore. Resolves null when cancelled.
     * @returns {Promise<null | { summary: { created: number, updated: number, unchanged: number, kept_newer: number, invalid: number, skipped: number }, problems: string[], apply: () => Promise<Object> }>}
     */
    async prepareImport() {
      const text = await files.pickText("application/json,.json");
      if (text == null) return null;
      let data;
      try { data = JSON.parse(text); } catch { throw new BackupError("That file isn't a Meowfee backup (it isn't JSON)"); }
      if (!data || !Array.isArray(data.items)) throw new BackupError("That file isn't a Meowfee backup (no items in it)");
      const dry = await backup.importAll(data, { dryRun: true });
      const t = dry.total || {};
      const summary = Object.fromEntries(["created", "updated", "unchanged", "kept_newer", "invalid", "skipped"].map((k) => [k, t[k] || 0]));
      return { summary, problems: dry.problems || [], apply: () => backup.importAll(data, { dryRun: false }) };
    },
  };
}
