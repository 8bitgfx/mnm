// The questions that push: which there are, what the user may change, and that they cost no turn of their own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSettings, DEFAULTS } from "../mnm/basics/config.mjs";
import { MAX_PUSHES, PUSH_LENGTH, PICKS, PUSHES, pushList, pushPoints } from "../mnm/agents/pushes.mjs";
import { script, sized, swarm } from "./fake-swarm.mjs";

test("the list is the standard one until the user changes it, and an empty one is off", () => {
  assert.deepEqual(DEFAULTS.pushes, PUSHES);
  assert.ok(PUSHES.length <= MAX_PUSHES && PUSHES.every((q) => q.length <= PUSH_LENGTH));
  assert.deepEqual([pushList([]), pushPoints([], [1]), pushPoints(PUSHES), pushPoints(PUSHES, [0, 99, 1.5])], [[], [], [], []], "nothing picked, nothing asked");
  assert.equal(pushPoints(PUSHES, [1, 1, 2, 3, 4]).length, PICKS);
  assert.deepEqual(pushPoints([" Half the code? ", "Half the code?", ""], [1, 2]), [{ from: "Questioner", stance: "refine", push: true, about: "Half the code?", text: "Half the code?" }]);
  assert.ok(PUSHES.flatMap((_, i) => pushPoints(PUSHES, [i + 1])).every((p) => p.about.length < 25), "each has a short name");
  for (const good of [[], ["Half the code?"]]) checkSettings({ pushes: good });
  for (const bad of ["x", [1], [" "], ["x".repeat(PUSH_LENGTH + 1)], Array(MAX_PUSHES + 1).fill("x")]) assert.throws(() => checkSettings({ pushes: bad }), /Wrong value for pushes/);
});

/** A normal job for which the Dispatcher picked these. */
const picks = (...push) => { const s = sized("normal"); return { ...s, dispatcher: () => ({ ...s.dispatcher(), push }) }; };
const settle = (briefs) => ({ brief }) => {
  briefs.push(brief);
  const { questions: _, ...small } = script()({ name: "lead" });
  return { ...small, rulings: [...brief.matchAll(/^(\d+)\. Questioner \(push\)/gm)].map((m) => ({ n: Number(m[1]), stance: Number(m[1]) % 2 ? "agree" : "dispute", text: "Because." })) };
};

test("the Lead rules on each of them where it settles the plan, and a no is nobody's objection", async () => {
  const briefs = [], { out, names, events } = await swarm({ ...picks(1, 2), settle: settle(briefs) }, {}, { config: { pushes: ["Can it be faster?", "Half the code?"] } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(names.filter((x) => x === "settle").length, 1);
  assert.match(briefs[0], /1\. Questioner \(push\) on [^\n]*: Can it be faster\?\n2\. Questioner \(push\) on [^\n]*: Half the code\?/);
  assert.match(briefs[0], /Good enough is a full answer[^]*Take at most one[^]*Never widen the goal/);
  assert.equal(events.filter((e) => e.type === "debate" && e.push && e.from === "Questioner").length, 1, "one line in the chat for all of them");
  assert.equal(events.filter((e) => e.type === "debate" && e.push && e.from === "Lead").length, 2);
  assert.doesNotMatch(out.notes.join() + out.unproven.join(), /Half the code/);
});

test("nobody but the Lead is sent optimizing, and he is asked once", async () => {
  const { t3 } = await swarm({ ...picks(1), settle: settle([]) }, {}, { config: { pushes: ["Can it be faster?"] } });
  assert.deepEqual(t3.seen.filter((a) => a.brief.includes("Can it be faster?")).map((a) => a.name), ["dispatcher", "settle"]);
});

test("a job that needs none is asked none, in a build and for an answer, and the Lead gets no extra turn", async () => {
  for (const mode of ["build", "plan"]) {
    const lead = mode === "plan" && { lead: ({ dir }) => ({ decision: "Use A.", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir }) };
    const { t3, events } = await swarm({ ...sized("normal"), ...lead }, {}, { config: { mode } });
    assert.match(t3.seen.find((a) => a.name === "dispatcher").brief, /- push: at most 2[^]*Most jobs need none[^]*1\. Can this be made better/);
    assert.deepEqual(events.filter((e) => e.type === "debate" && e.push), [], mode);
    assert.ok(!t3.seen.some((a) => a.name !== "dispatcher" && a.brief.includes(PUSHES[0])), mode);
    if (mode === "build") assert.ok(!t3.seen.some((a) => a.name === "settle"));
  }
});

test("a small job is never held up for them, and off means off", async () => {
  const small = await swarm({ ...sized("small"), dispatcher: () => ({ ...sized("small").dispatcher(), push: [1] }) });
  assert.ok(!small.names.includes("settle"), small.names.join());
  const briefs = [], off = await swarm({ ...picks(1), settle: settle(briefs) }, {}, { config: { pushes: [] } });
  assert.ok(!off.names.includes("settle") && !briefs.length, off.names.join());
});
