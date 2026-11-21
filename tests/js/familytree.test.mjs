// The family tree's pure logic: kinship (with cycles from relatives who married) and a
// layout that stays fast and terminates on big or tangled trees. Names are made up.
import assert from "node:assert/strict";

const F = await import(new URL("../../src/meowfee/static/js/life/familytree.js", import.meta.url).href);

// Two great-grandparents; their grandchildren's children (second cousins) marry.
function collapse() {
  const P = (id, name, gender, parents = [], partners = [], extra = {}) => ({ id, name, gender, parents, partners, ...extra });
  return [
    P(1, "Great-grandpa", "m", [], [2]), P(2, "Great-grandma", "f", [], [1]),
    P(3, "Grandpa A", "m", [1, 2]), P(4, "Grandma B", "f", [1, 2]),
    P(5, "Dad", "m", [3]), P(6, "Aunt", "f", [4]),
    P(7, "Me", "m", [5], [8]), P(8, "Wife", "f", [6], [7]),
    P(9, "Kid", "f", [7, 8]),
  ];
}

export const tests = {
  "familytree: kinship with a cycle (pedigree collapse)"() {
    const people = collapse(), g = F.graph(people);
    const rel = F.relationsTo(g, 7);
    assert.deepEqual(rel.get(8), ["Wife", "Second cousin"]);
    assert.equal(F.relText(rel.get(8)), "Wife · also second cousin");
    assert.deepEqual(rel.get(9), ["Daughter"]);
    assert.deepEqual(rel.get(1), ["Great-grandfather"]);
    assert.equal(rel.get(6)[0], "Mother-in-law");
    assert.ok(rel.get(6).includes("First cousin once removed"));
    // the layout places everyone once, and the cross-family marriage is a connector
    const lay = F.layout(people, 7, { g });
    assert.equal(lay.x.size, people.length);
    const cells = new Set(people.map((p) => `${lay.x.get(p.id)},${lay.y.get(p.id)}`));
    assert.equal(cells.size, people.length, "two people in the same place");
    assert.ok(lay.extra.some((e) => e.kind === "marriage" && [e.a, e.b].sort().join() === "7,8"));
  },
  "familytree: a parent cycle in bad data doesn't loop"() {
    const people = [{ id: 1, name: "A", parents: [2] }, { id: 2, name: "B", parents: [1] }, { id: 3, name: "C", parents: [3], partners: [3] }];
    const g = F.graph(people);
    const lay = F.layout(people, 1, { g });
    assert.equal(lay.x.size, 3);
    assert.ok(F.relationsTo(g, 1).get(2));
  },
  "familytree: in-laws, cousins, and spouses sit beside their partner"() {
    const people = [
      { id: 1, name: "Pa", gender: "m", partners: [2] }, { id: 2, name: "Ma", gender: "f", partners: [1], lineage: "spouse" },
      { id: 3, name: "Son", gender: "m", parents: [1, 2], partners: [4] }, { id: 4, name: "Wife", gender: "f", partners: [3], lineage: "spouse" },
      { id: 5, name: "Her dad", gender: "m" },
    ];
    people[3].parents = [5];   // married in, but her father is in the tree too
    const g = F.graph(people), rel = F.relationsTo(g, 1);
    assert.equal(rel.get(4)[0], "Daughter-in-law");
    const lay = F.layout(people, 1, { g });
    assert.equal(lay.y.get(4), lay.y.get(3));
    assert.equal(Math.abs(lay.x.get(4) - lay.x.get(3)), F.W + F.PGAP);
    assert.ok(lay.extra.some((e) => e.kind === "parent" && e.a === 5 && e.b === 4));
    assert.equal(F.kinship("UUUDDD", null), "Second cousin");
    assert.equal(F.kinship("UUUUDDDD", null), "Third cousin");
    assert.equal(F.kinship("UUDDD", null), "First cousin once removed");
  },
  "familytree: children sit under their own parents, collapsing hides them"() {
    const people = [{ id: 1, name: "Root" }];
    let id = 2;
    for (let a = 0; a < 4; a++) { const k = id++; people.push({ id: k, name: `K${k}`, parents: [1] }); for (let b = 0; b < 5; b++) people.push({ id: id++, name: `G${id}`, parents: [k] }); }
    const lay = F.layout(people, 1);
    for (const p of people) for (const q of p.parents || []) {
      const kids = people.filter((c) => (c.parents || []).includes(q)).map((c) => lay.x.get(c.id));
      const mid = (Math.min(...kids) + Math.max(...kids)) / 2;
      assert.ok(Math.abs(mid - lay.x.get(q)) < 1, "a parent isn't over their children");
    }
    const folded = F.layout(people, 1, { collapsed: new Set([2]) });
    assert.equal(folded.hiddenBelow.get(2), 5);
    assert.equal(folded.shownCount, people.length - 5);
    assert.equal(F.layout(people, 1, { maxGen: 1 }).shownCount, 5);
  },
  "familytree: 5,000 people lay out quickly"() {
    const people = [];
    let n = 0;
    const add = (parents) => { const p = { id: ++n, name: `P${n}`, born: String(1800 + (parents.length ? 25 : 0)), parents, partners: [] }; people.push(p); return p; };
    const q = [add([])];
    while (people.length < 5000) {
      const p = q.shift();
      const s = { id: ++n, name: `S${n}`, partners: [p.id], lineage: "spouse" }; people.push(s); p.partners.push(s.id);
      for (let k = 0; k < 3 && people.length < 5000; k++) q.push(add([p.id, s.id]));
    }
    // and a few cross-family marriages
    for (let i = 4000; i < 4010; i++) { people[i].partners.push(people[i + 300].id); people[i + 300].partners.push(people[i].id); }
    const t = Date.now();
    const g = F.graph(people), lay = F.layout(people, 1, { g });
    F.relationsTo(g, people[4500].id);
    const ms = Date.now() - t;
    assert.equal(lay.x.size, people.length);
    assert.ok(ms < 1500, `took ${ms} ms`);
    assert.ok(F.around(g, people, people[4500].id, 3).length < people.length);
  },
};
