// @ts-check
// domain/system/release — is a newer Android app out? Pure: compares the installed app's
// versionName with the newest GitHub release tag the server reports (v1.25.2 > 1.25.1).

/** "v1.25.2" → [1, 25, 2]; "dev" or missing parts count as 0. */
export function versionParts(v) {
  return String(v || "0").trim().replace(/^v/i, "").split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
}

/** True when `latest` (a release tag or version) is newer than `installed`. */
export function isNewerRelease(installed, latest) {
  if (!latest) return false;
  const a = versionParts(installed), b = versionParts(latest);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  }
  return false;
}

/**
 * What to offer, from the last check ({ installed, version, url }) and the version the person
 * dismissed: { version, tag, url } for a newer release not dismissed yet, else null.
 * @param {{ installed?: string, version?: string|null, url?: string }|null} seen
 * @param {string|null} dismissed
 */
export function apkNotice(seen, dismissed = null) {
  if (!seen?.version || !isNewerRelease(seen.installed, seen.version)) return null;
  const version = versionParts(seen.version).join(".");
  if (dismissed && !isNewerRelease(dismissed, version)) return null;
  return { version, tag: `v${version}`, url: seen.url || "https://meowfee.com/download" };
}
