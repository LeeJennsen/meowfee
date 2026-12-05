// Auto-Sync notification capture: the setup stages and the test-alert check (domain/finance/capture).
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const C = await js("domain/finance/capture.js");
const NOW = 1_800_000_000;

export const tests = {
  "capture stage: a browser can't read notifications (Android browsers are sent to the app)"() {
    assert.deepEqual(C.captureStage({ native: false, android: true }), { stage: "web", tone: "none", label: "Open in the Meowfee app", action: "open-app" });
    assert.equal(C.captureStage({ native: false, android: false }).action, null);
  },
  "capture stage: off → link missing on this phone → permission → waiting → live"() {
    const base = { native: true, now: NOW };
    assert.equal(C.captureStage({ ...base, on: false }).stage, "off");
    assert.equal(C.captureStage({ ...base, on: true, linked: false, listening: true }).stage, "link");
    assert.equal(C.captureStage({ ...base, on: true, linked: null, listening: false }).stage, "permission");   // old app: can't tell, so trust it
    assert.equal(C.captureStage({ ...base, on: true, linked: true, listening: false }).action, "allow");
    const waiting = C.captureStage({ ...base, on: true, linked: true, listening: true });
    assert.deepEqual([waiting.stage, waiting.tone, waiting.action], ["waiting", "warn", "test"]);
    const live = C.captureStage({ ...base, on: true, linked: true, listening: true, phoneAt: NOW - 3600 });
    assert.deepEqual([live.stage, live.tone, live.label], ["live", "good", "Connected & listening"]);
  },
  "capture stage: a phone silent for over a week goes back to waiting"() {
    const s = C.captureStage({ native: true, on: true, linked: true, listening: true, phoneAt: NOW - C.LIVE_FOR_S - 1, now: NOW });
    assert.equal(s.stage, "waiting");
  },
  "test alert arrived: the server's tested_at is at or after the send (2 s clock slack)"() {
    assert.equal(C.testArrived(null, NOW), false);
    assert.equal(C.testArrived({ tested_at: null }, NOW), false);
    assert.equal(C.testArrived({ tested_at: NOW - 60 }, NOW), false);
    assert.equal(C.testArrived({ tested_at: NOW - 1 }, NOW), true);
    assert.equal(C.testArrived({ tested_at: NOW + 5 }, NOW), true);
  },
};
