import assert from "node:assert/strict";

const { redirectOf, toolPath, topOf, migrateOpenGroups, mergedKey } = await import(new URL("../../src/meowfee/static/js/app/sections.js", import.meta.url).href);

export const tests = {
  "sections: old addresses land on the new ones"() {
    assert.equal(redirectOf("#/home"), "#/today");
    assert.equal(redirectOf("#/life"), "#/tools");
    assert.equal(redirectOf("#/life/water"), "#/wellbeing/water");
    assert.equal(redirectOf("#/life/calendar/month"), "#/plans/calendar/month");
    assert.equal(redirectOf("#/life/diary"), "#/plans/notes/diary");
    assert.equal(redirectOf("#/plans/diary/streak"), "#/plans/notes/diary/streak");
    assert.equal(redirectOf("#/today/alarms/timer"), "#/plans/calendar/alarms/timer");
    assert.equal(redirectOf("#/plans/story/timeline"), "#/plans/memories/timeline");
    assert.equal(redirectOf("#/life/countdowns"), "#/plans/calendar/countdowns");
    assert.equal(redirectOf("#/plans/notes/diary"), null);
    assert.equal(redirectOf("#/life/budget/bills"), "#/finance/bills");
    assert.equal(redirectOf("#/life/library"), "#/play/library");
    assert.equal(redirectOf("#/life/weather"), "#/today/weather");
    assert.equal(redirectOf("#/wellbeing/water"), null);
    assert.equal(redirectOf("#/chat"), null);
    assert.equal(redirectOf(""), null);
  },
  "sections: tool paths and the section a route is in"() {
    assert.equal(toolPath("budget"), "#/finance");
    assert.equal(toolPath("diary"), "#/plans/notes/diary");
    assert.equal(toolPath("story"), "#/plans/memories");
    assert.equal(toolPath("wishes"), "#/plans/lists/wishes");
    assert.equal(topOf("chat"), "together");
    assert.equal(topOf("pet/shop"), "play");
    assert.equal(topOf("wellbeing/water"), "wellbeing");
  },
  "sections: pins of merged tools count for their new home"() {
    assert.equal(mergedKey("memos"), "notes");
    assert.equal(mergedKey("story"), "memories");
    assert.equal(mergedKey("water"), "water");
  },
  "sections: open menu groups from before carry over"() {
    assert.deepEqual(migrateOpenGroups(["life", "play"]).sort(), ["plans", "play", "wellbeing"]);
    assert.deepEqual(migrateOpenGroups(null), []);
  },
};
