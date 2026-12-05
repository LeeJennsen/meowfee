// domain/finance/capture — where Auto-Sync's notification capture stands, and the one next step.
// Pure: the screen passes what it knows (server status, the phone's permission state, the clock).
//
// Stages, in the order a person walks through them:
//   web        – not in the Android app (notifications can only be read there)
//   off        – no capture link yet
//   link       – a link exists but this phone hasn't saved it (old app, or set up on another phone)
//   permission – saved, but Android's notification access for Meowfee is off
//   waiting    – allowed; nothing has arrived from this phone yet (send a test alert)
//   live       – allowed and the phone has reached the server (a test or a real alert)

/** How long a phone "last seen" still counts as connected (a week: alerts can be days apart). */
export const LIVE_FOR_S = 7 * 24 * 3600;

/**
 * @param {{ native?: boolean, android?: boolean, on?: boolean, linked?: boolean|null,
 *   listening?: boolean, phoneAt?: number|null, now?: number }} s
 *   linked: whether this phone holds the link (null when the app is too old to say)
 *   phoneAt/now: seconds since the epoch (phoneAt: when this phone last reached the server)
 * @returns {{ stage: "web"|"off"|"link"|"permission"|"waiting"|"live", tone: "none"|"warn"|"good", label: string, action: string|null }}
 */
export function captureStage({ native = false, android = false, on = false, linked = null, listening = false, phoneAt = null, now = 0 } = {}) {
  if (!native) return { stage: "web", tone: "none", label: android ? "Open in the Meowfee app" : "Android app only", action: android ? "open-app" : null };
  if (!on) return { stage: "off", tone: "warn", label: "Off", action: "enable" };
  if (linked === false) return { stage: "link", tone: "warn", label: "Not set up on this phone", action: "enable" };
  if (!listening) return { stage: "permission", tone: "warn", label: "Permission needed", action: "allow" };
  // Only the phone itself counts (a test from this page proves the server, not the listener).
  if (phoneAt && now - phoneAt <= LIVE_FOR_S) return { stage: "live", tone: "good", label: "Connected & listening", action: "test" };
  return { stage: "waiting", tone: "warn", label: "Listening · send a test", action: "test" };
}

/** Whether a test sent at `sentAt` has arrived: the server's tested_at is the same or later. */
export function testArrived(status, sentAt) {
  return !!status?.tested_at && status.tested_at >= sentAt - 2;   // 2 s of clock difference allowed
}
