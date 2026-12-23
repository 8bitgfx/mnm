// The questions that push: which there are, what the user may change, and that they cost no turn of their own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSettings, DEFAULTS } from "../mnm/basics/config.mjs";
import { MAX_PUSHES, PUSH_LENGTH, PUSHES, pushPoints } from "../mnm/agents/pushes.mjs";
import { script, sized, swarm } from "./fake-swarm.mjs";

test("the list is the standard one until the user changes it, and an empty one is off", () => {
  assert.deepEqual(DEFAULTS.pushes, PUSHES);
  assert.ok(PUSHES.length <= MAX_PUSHES && PUSHES.every((q) => q.length <= PUSH_LENGTH));
  assert.deepEqual(pushPoints([]), []);
  assert.deepEqual(pushPoints([" Half the code? ", "Half the code?", ""]), [{ from: "Questioner", stance: "refine", push: true, about: "Half the code?", text: "Half the code?" }]);
  assert.ok(pushPoints().every((p) => p.about.length < 25), "each has a short name");
  for (const good of [[], ["Half the code?"]]) checkSettings({ pushes: good });
  for (const bad of ["x", [1], [" "], ["x".repeat(PUSH_LENGTH + 1)], Array(MAX_PUSHES + 1).fill("x")]) assert.throws(() => checkSettings({ pushes: bad }), /Wrong value for pushes/);
});

const settle = (briefs) => ({ brief }) => {
  briefs.push(brief);
  const { questions: _, ...small } = script()({ name: "lead" });
  return { ...small, rulings: [...brief.matchAll(/^(\d+)\. Questioner \(push\)/gm)].map((m) => ({ n: Number(m[1]), stance: Number(m[1]) % 2 ? "agree" : "dispute", text: "Because." })) };
};

test("the Lead rules on each of them where it settles the plan, and a no is nobody's objection", async () => {
  const briefs = [], { out, names, events } = await swarm({ ...sized("normal"), settle: settle(briefs) }, {}, { config: { pushes: ["Can it be faster?", "Half the code?"] } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(names.filter((x) => x === "settle").length, 1);
  assert.match(briefs[0], /1\. Questioner \(push\) on [^\n]*: Can it be faster\?\n2\. Questioner \(push\) on [^\n]*: Half the code\?/);
  assert.match(briefs[0], /Good enough is a full answer[^]*Take at most one[^]*Never widen the goal/);
  assert.equal(events.filter((e) => e.type === "debate" && e.push && e.from === "Questioner").length, 1, "one line in the chat for all of them");
  assert.equal(events.filter((e) => e.type === "debate" && e.push && e.from === "Lead").length, 2);
  assert.doesNotMatch(out.notes.join() + out.unproven.join(), /Half the code/);
});

test("nobody but the Lead is sent optimizing, and he is asked once", async () => {
  const { t3 } = await swarm({ ...sized("normal"), settle: settle([]) }, {}, { config: { pushes: ["Can it be faster?"] } });
  assert.deepEqual(t3.seen.filter((a) => a.brief.includes("Can it be faster?")).map((a) => a.name), ["settle"]);
});

test("a small job is never held up for them, and off means off", async () => {
  const small = await swarm(sized("small"));
  assert.ok(!small.names.includes("settle"), small.names.join());
  const briefs = [], off = await swarm({ ...sized("normal"), settle: settle(briefs) }, {}, { config: { pushes: [] } });
  assert.ok(!off.names.includes("settle") && !briefs.length, off.names.join());
});
