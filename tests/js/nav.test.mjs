import assert from "node:assert/strict";

const { upTarget, routeKey } = await import(new URL("../../src/meowfee/static/js/ui/shell/nav.js", import.meta.url).href);
const routes = {
  home: {}, play: {}, life: {}, chat: {}, "pet/games": { back: "#/pet" },
  "play/ttt": { back: "#/play" }, "play/checkers": { back: "#/play" }, "life/money": { back: "#/life" },
};

export const tests = {
  "nav: route keys"() {
    assert.equal(routeKey(routes, "#/play/checkers/f/12"), "play/checkers");
    assert.equal(routeKey(routes, "#/play"), "play");
    assert.equal(routeKey(routes, ""), "home");
    assert.equal(routeKey(routes, "#/nope"), "home");
  },
  "nav: leaving a game opened from another game goes up to Play, not back to that game"() {
    assert.equal(upTarget(routes, "#/play/ttt", "#/play/checkers"), "#/play");
    assert.equal(upTarget(routes, "#/play/ttt/p", "#/play/checkers"), "#/play");
  },
  "nav: leaving a game opened from the hub or elsewhere goes back there"() {
    assert.equal(upTarget(routes, "#/play/ttt", "#/play"), null);
    assert.equal(upTarget(routes, "#/play/ttt", "#/pet/games"), null);
    assert.equal(upTarget(routes, "#/play/ttt", "#/chat"), null);
  },
  "nav: opened from a link or a reload goes up"() {
    assert.equal(upTarget(routes, "#/play/checkers/f/3", null), "#/play");
  },
  "nav: sections of one tool use history"() {
    assert.equal(upTarget(routes, "#/life/money/goals", "#/life/money"), null);
  },
};
