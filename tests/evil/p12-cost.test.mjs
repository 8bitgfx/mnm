// P12: what the Wildcard costs: one turn, or none.
import assert from "node:assert/strict";
import { test } from "node:test";
import { git, swarm } from "../../swarm/test/fake-swarm.mjs";
import { bold, turns } from "./help.mjs";

const ask = { "Round?": "No" }, wildcard = bold({ "src/add.js": "export const add = (a, b) => b + a;\n" });
const gone = ({ out, dir, names, events }, about) => {
  assert.equal(out.ok, true, `${about}: ${JSON.stringify(out)}`);
  const team = events.find((e) => e.type === "start").team;
  assert.deepEqual([turns(names), team.includes("Wildcard"), events.some((e) => [e.who, e.from].includes("Wildcard")), git(dir, "branch", "--list", "mnm/*/wildcard")], [[], false, false, ""], about);
};

test("P12 a build takes exactly one turn more with the Wildcard, and none of them when switched off or straight", async () => {
  // "stand-in turn-count tests verify Wildcard adds at most 1 Wildcard turn in plan and build runs"
  const on = await swarm({ wildcard }, ask), off = await swarm({ wildcard }, ask, { config: { wildcard: false } });
  assert.equal(on.out.ok, true, JSON.stringify(on.out));
  assert.deepEqual([...on.names].sort(), [...off.names, "wildcard"].sort());
  // "wildcard: false (--off wildcard / --off bold) and straight: true (--straight) omit Wildcard completely (0 turns)"
  gone(off, "off in the settings");
  gone(await swarm({ wildcard }, {}, { options: { straight: true } }), "straight");
});

test("P12 a run that T3 starts again after every wait still pays the Wildcard once", async () => {
  // "Wildcard runs at most 1 AI turn per plan or build run (no retries ...)"
  let calls = 0;
  const { out, t3, names, dir } = await swarm({ wildcard: (c) => { calls++; return wildcard(c); } }, ask, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.ok(t3.replays() > 3);
  assert.deepEqual([calls, turns(names)], [1, ["wildcard"]]);
  assert.equal(git(dir, "show", `${out.branch.replace(/main$/, "wildcard")}:src/add.js`), "export const add = (a, b) => b + a;");
});
