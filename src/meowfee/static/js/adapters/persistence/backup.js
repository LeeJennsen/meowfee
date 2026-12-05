// adapters/persistence/backup — BackupRepository over GET /api/export, POST /api/import and the
// transactions CSV (GET /api/export/expense.csv).
import { api, backend } from "../../core.js";

/** @returns {import("../../application/ports.js").BackupRepository} */
export function restBackup() {
  return {
    exportAll: () => api("/api/export", { fresh: true }),
    importAll: (data, { dryRun }) => api(`/api/import?dry_run=${dryRun ? "true" : "false"}`, { method: "POST", body: data }),
    csvUrl: () => backend("/api/export/expense.csv"),
  };
}
