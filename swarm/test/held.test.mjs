// Did a fix hold? Counted over synthetic logs: only runs that had the fix and could show the problem, and how many clean ones are enough.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { improve, report, view } from "../app/improve.mjs";
import { enough, held } from "../mnm/improve/held.mjs";
import { all, fixes, groups, note, set } from "../mnm/improve/improve.mjs";
import { could, tell } from "../mnm/improve/noticed.mjs";
import { withHome } from "./helpers.mjs";

const KEY = "lost a repair of what the review found", fix = fixes().find((f) => f.key === KEY);
const day = (n) => new Date(Date.parse(fix.at) + n * 86400000).toISOString();
/** A run `n` days after the fix whose repair failed after an hour, was done, or never was. */
function save(id, n, state, more = {}) {
  const dir = path.join(process.env.MNM_HOME, "runs"), at = day(n);
  fs.mkdirSync(dir, { recursive: true });
  const events = [{ type: "start", mode: "build", at, ...more }, ...(state ? [{ type: "job", job: "fix review", state, seconds: 3600, at }] : []), { type: "end", ok: true, outcome: "completed", at }];
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), events.map((e) => JSON.stringify(e) + "\n").join(""));
}
const now = () => held().find((f) => f.key === KEY);
/** Ten runs before the fix, three of which had the problem. */
const before = () => { for (let n = 0; n < 10; n++) save(`old${n}`, -1, n < 3 ? "failed" : "done"); };
const clean = async (from, to) => { for (let n = from; n < to; n++) { save(`new${n}`, 1, "done"); await tell(`new${n}`); } };

test("so many clean runs are enough that luck would do it in less than 1 of 20 cases", () => {
  assert.deepEqual([0.3, 0.5, 0.9, 1, 0.125].map(enough), [9, 5, 3, 3, 23]);
  assert.equal(enough(0), null);
});

test("8 clean runs are too early, 9 show that it held, and one that has it again came back and opens it again", () => withHome({}, async () => {
  before();
  await note({ kind: "problem", text: "All work on a repair was thrown away", by: "code", key: KEY, run: "old0", minutes: 60 });
  assert.equal(groups(all()).length, 0, "fixed, so nobody needs the older note");
  await clean(0, 8);
  assert.deepEqual([now().state, now().says, now().before], ["too early", "too early (8 of 9 clean)", { runs: 10, had: 3 }]);
  await clean(8, 9);
  assert.equal(now().state, "held");
  assert.equal(view().items.length, 0);
  save("bad", 2, "failed"); await tell("bad"); await tell("bad");
  assert.deepEqual([now().state, now().back, now().clean], ["came back", ["bad"], 9]);
  const [item] = view().items;
  assert.deepEqual([item.back, all().find((i) => i.key).seen], [{ run: "bad", at: fix.at, commit: fix.commit, text: fix.text }, 2]);
  assert.match(report(all()[0]).body, /Not new:.*4dae5bc.*came back/);
  const said = [], { log } = console;
  console.log = (t) => said.push(t);
  try { await improve(["list"], { save() {} }); } finally { console.log = log; }
  assert.match(said.join(), /CAME BACK in run bad, although fixed on 2026-12-24 \(4dae5bc\): A repair/);
  assert.match(said.join(), new RegExp(`- ${KEY} \\(4dae5bc\\): came back in 1 of 10, last in run bad`));
}));

test("a run that had no repair, one that still goes on and one without the fix say nothing", () => withHome({}, async () => {
  before(); await clean(0, 2);
  save("plan", 1, null, { mode: "plan" }); await tell("plan");
  save("late", 1, "failed"); // started on an older version after the fix was made: nothing says that it had it
  save("own", 1, "failed", { project: path.join(process.env.MNM_HOME, "improve", "x", "mnm") }); await tell("own");
  fs.writeFileSync(path.join(process.env.MNM_HOME, "runs/going.jsonl"), JSON.stringify({ type: "start", at: day(1) }) + "\n");
  assert.deepEqual([now().says, now().before.runs], ["too early (2 of 9 clean)", 10]);
  const e = { type: "job", job: "repair build1", state: "done" };
  assert.deepEqual([could(KEY, [e]), could("lost a repair of failed checks", [e]), could("tests without a promise", [e])], [false, true, false]);
}));

test("a problem that no earlier run had is never called held", () => withHome({}, async () => {
  save("old", -1, "done"); await clean(0, 5);
  assert.deepEqual([now().state, now().needs], ["too early", null]);
}));

test("what was sent, or dropped because a team found nothing, opens again; what the user turned down doesn't", () => withHome({}, async () => {
  const open = async (id, change) => { set(all()[0].id, { back: null, ...change }); save(id, 1, "failed"); await tell(id); return all()[0]; };
  save("first", 1, "failed"); await tell("first");
  const sent = await open("a", { state: "sent", url: "https://x" });
  assert.deepEqual([sent.state, sent.url, sent.back.run], ["new", null, "a"]);
  assert.equal((await open("b", { state: "dropped", tried: "there was nothing to fix" })).state, "new");
  assert.equal((await open("c", { state: "dropped", tried: null })).state, "dropped");
  assert.equal(view().items.length, 0);
  assert.equal(now().state, "came back", "but the count still says so");
}));

test("a note about what is fixed by now is gone from the list, and the same after the fix counts", () => withHome({}, async () => {
  const say = (id, last) => set(id, { kind: "problem", text: "A worker got a Nothing was changed rejection after its commit was merged into the branch already", by: "agent", at: last, last, state: "new", seen: 1 });
  say("a", "2026-12-16T10:00:00Z");
  assert.equal(groups(all()).length, 0);
  say("b", "2026-12-18T10:00:00Z");
  assert.deepEqual(groups(all()).map((g) => g[0].id), ["b"]);
}));
