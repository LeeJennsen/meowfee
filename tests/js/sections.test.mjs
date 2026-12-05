import assert from "node:assert/strict";

const { redirectOf, toolPath, topOf, migrateOpenGroups, mergedKey } = await import(new URL("../../src/meowfee/static/js/ui/shell/sections.js", import.meta.url).href);

export const tests = {
  "sections: old addresses land on the new ones (Wellbeing and Plans became Life)"() {
    assert.equal(redirectOf("#/home"), "#/today");
    assert.equal(redirectOf("#/wellbeing"), "#/life");
    assert.equal(redirectOf("#/plans"), "#/life");
    assert.equal(redirectOf("#/wellbeing/water"), "#/life/water");
    assert.equal(redirectOf("#/wellbeing/log"), "#/life/log");
    assert.equal(redirectOf("#/plans/calendar/month"), "#/life/calendar/month");
    assert.equal(redirectOf("#/plans/diary/streak"), "#/life/notes/diary/streak");
    assert.equal(redirectOf("#/plans/story/timeline"), "#/life/memories/timeline");
    assert.equal(redirectOf("#/life/diary"), "#/life/notes/diary");
    assert.equal(redirectOf("#/life/countdowns"), "#/life/calendar/countdowns");
    assert.equal(redirectOf("#/today/alarms/timer"), "#/life/calendar/alarms/timer");
    assert.equal(redirectOf("#/life/budget/bills"), "#/finance/bills");
    assert.equal(redirectOf("#/life/library"), "#/play/library");
    assert.equal(redirectOf("#/life/weather"), "#/today/weather");
    for (const current of ["#/life", "#/life/water", "#/life/log", "#/life/notes/diary", "#/chat", ""]) assert.equal(redirectOf(current), null, current);
  },
  "sections: tool paths and the tab a route is in"() {
    assert.equal(toolPath("budget"), "#/finance");
    assert.equal(toolPath("water"), "#/life/water");
    assert.equal(toolPath("diary"), "#/life/notes/diary");
    assert.equal(toolPath("story"), "#/life/memories");
    assert.equal(toolPath("wishes"), "#/life/lists/wishes");
    assert.equal(toolPath("weather"), "#/today/weather");
    assert.equal(topOf("chat"), "together");
    assert.equal(topOf("pet/shop"), "play");
    assert.equal(topOf("life/water"), "life");
    assert.equal(topOf("wellbeing/water"), "life");
    assert.equal(topOf("settings/look"), "today");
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
