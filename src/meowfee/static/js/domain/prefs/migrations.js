// domain/prefs/migrations — versioned upgrades of saved settings (the meowfee.* keys).
// Pure: each step takes a plain { key: stringValue } object and returns a new one, never
// touching storage. adapters/persistence/prefs.js snapshots the old values first, runs the
// steps in order and writes the result. Steps must be idempotent (running one twice is safe).

export const VERSION_KEY = "meowfee.prefs.version";
export const BACKUP_PREFIX = "meowfee.backup.v";
export const KEEP_BACKUPS = 2;

const json = (s, fallback) => { try { const v = JSON.parse(s); return v ?? fallback; } catch { return fallback; } };

/** Sidebar groups saved before the 6-section layout ("life", "pet") → their sections. */
export function migrateOpenGroups(list) {
  if (!Array.isArray(list)) return [];
  const out = new Set();
  for (const k of list) {
    if (k === "life") { out.add("wellbeing"); out.add("plans"); } else if (k === "pet") out.add("play"); else if (typeof k === "string") out.add(k);
  }
  return [...out];
}

/**
 * Each step: { to: version, name, run(prefs) → prefs }. Ordered by `to`.
 * v1: settings saved under the old app name (voi.*) move to meowfee.* (the newer value
 *     wins when both exist), and old sidebar groups are rewritten for the current sections.
 */
export const MIGRATIONS = [
  {
    to: 1,
    name: "voi.* names and old sidebar groups",
    run(p) {
      const out = {};
      for (const [k, v] of Object.entries(p)) if (!k.startsWith("voi.")) out[k] = v;
      for (const [k, v] of Object.entries(p)) if (k.startsWith("voi.") && out["meowfee." + k.slice(4)] == null) out["meowfee." + k.slice(4)] = v;
      if (out["meowfee.side.open"] != null) out["meowfee.side.open"] = JSON.stringify(migrateOpenGroups(json(out["meowfee.side.open"], [])));
      return out;
    },
  },
];

/**
 * Registered by Milestone 3 with the new look (here so it's written and tested next to the
 * others). Colour themes → Kinari light / Evening Kissaten dark; "Mocha night" → dark;
 * café look and emoji icons retired; the old full / gentle / off motion → ambient on / off;
 * Wellbeing and Plans sidebar groups → Life.
 */
export const M3_MIGRATIONS = [
  {
    to: 2,
    name: "MUJI look and the Life tab",
    run(p) {
      const out = { ...p };
      if (out["meowfee.theme"] != null) {
        const t = json(out["meowfee.theme"], {});
        const dark = t.mode === "dark" || t.theme === "night" || t.theme === "mocha-night";
        const { look, theme, ...rest } = t;
        out["meowfee.theme"] = JSON.stringify({ ...rest, theme: "kinari", mode: dark ? "dark" : "light", icons: "line" });
      }
      if (out["meowfee.fx"] != null) out["meowfee.fx"] = out["meowfee.fx"] === "off" ? "off" : "on";
      if (out["meowfee.side.open"] != null) {
        const g = migrateOpenGroups(json(out["meowfee.side.open"], []));
        const life = g.includes("wellbeing") || g.includes("plans");
        out["meowfee.side.open"] = JSON.stringify([...new Set(g.filter((k) => k !== "wellbeing" && k !== "plans").concat(life ? ["life"] : []))]);
      }
      return out;
    },
  },
];

/** The version settings are at (0 when never migrated). */
export const versionOf = (p) => Number.parseInt(p[VERSION_KEY], 10) || 0;

/**
 * Run every step above the saved version.
 * @returns {{ prefs: Object<string,string>, from: number, to: number, ran: string[] }}
 */
export function migrate(prefs, steps = MIGRATIONS) {
  const from = versionOf(prefs);
  let p = { ...prefs };
  const ran = [];
  for (const s of [...steps].sort((a, b) => a.to - b.to)) {
    if (s.to <= from) continue;
    p = s.run(p);
    for (const [k, v] of Object.entries(p)) if (typeof v !== "string") throw new TypeError(`Migration ${s.to} left ${k} as ${typeof v}`);
    p[VERSION_KEY] = String(s.to);
    ran.push(s.name);
  }
  return { prefs: p, from, to: versionOf(p), ran };
}

/** Backup keys, oldest first, and which ones to drop to keep the newest `keep`. */
export function backupsToPrune(keys, keep = KEEP_BACKUPS) {
  const list = keys.filter((k) => k.startsWith(BACKUP_PREFIX)).sort((a, b) => Number(a.slice(BACKUP_PREFIX.length)) - Number(b.slice(BACKUP_PREFIX.length)));
  return list.slice(0, Math.max(0, list.length - keep));
}
