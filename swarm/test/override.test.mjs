// The Judge's better brief: when a search for one that the user asked for runs, which text a run uses, and when the old one comes back. No model is asked.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { learn, learned, toLearn, undo } from "../app/better-brief.mjs";
import { judge } from "../mnm/agents/brief-checking.mjs";
import { better, hashes, hashOf, inUse, log, put, reword, textOf } from "../mnm/improve/override.mjs";
import { roleOf } from "../mnm/improve/cases.mjs";
import { folder, withHome } from "./helpers.mjs";

const role = roleOf("judge"), OLD = role.text(), GOOD = OLD.replace("That is all you do now.", "Luck counts."), HAD = hashOf(OLD);
const here = (...p) => path.join(process.env.MNM_HOME, ...p);
const answer = (right, i) => ({ wrongTests: right === "test" ? [{ file: "f", test: `P${i} x`, reason: "" }] : [], broken: right === "work" ? ["x"] : [] });
/** A case; `said`: what the Judge blamed in the run. */
const c = (i, right, { said = right, brief = HAD } = {}) => ({ id: `c${i}`, role: "judge", run: "r", at: `2026-12-24T08:0${i}:00Z`, model: "m", brief, slots: { goal: "g", contract: "c", acceptance: "a", log: `CASE${i} ${right} fails` }, more: "", read: "code", labels: [{ test: `P${i} x`, right, proof: "it ran again" }], answer: answer(said, i) });
const SIX = [c(1, "work"), c(2, "test"), c(3, "nobody", { said: "work" }), c(4, "work"), c(5, "test"), c(6, "nobody", { said: "work" })];
const keep = (...cs) => cs.forEach((x) => { fs.mkdirSync(here("cases/judge"), { recursive: true }); fs.writeFileSync(here(`cases/judge/${x.id}.json`), JSON.stringify(x)); });
const engine = path.join(folder({ "engine.mjs": `
import readline from "node:readline";
const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator](), next = async () => { const l = await lines.next(); if (l.done) process.exit(3); return JSON.parse(l.value); };
const ask = (x) => { console.log(JSON.stringify(x)); return next(); }, job = await next();
const { text } = await ask({ op: "write", prompt: "p" });
await ask({ op: "score", text, cases: job.held });
console.log(JSON.stringify({ op: "end", found: [{ text, score: 1 }] })); process.exit(0);` }), "engine.mjs");
/** `right(prompt, kind)`: whether the model gets a case right. */
const world = (right = (p, kind) => kind !== "nobody" || p.includes("Luck counts."), more = {}) => {
  const w = { asked: 0, running: async () => false, pick: async () => ({ id: "x:m", model: "m" }), project: () => "proj", program: () => [process.execPath, engine],
    ask: () => async (kind, p) => { w.asked++; if (kind === "write") return { text: GOOD }; const [, i, real] = /CASE(\d) (\w+)/.exec(p); return { output: answer(right(p, real) ? real : real === "work" ? "test" : "work", i) }; }, ...more };
  return w;
};
const home = (f, contribute) => withHome(contribute ? { "swarm.json": { contribute } } : {}, f);

test("a better brief is found, used and told when the user has it learn, once a week and only with something new", () => home(async () => {
  keep(...SIX);
  const w = world();
  assert.equal(toLearn(), true);
  await learn(w);
  assert.equal(textOf("judge"), GOOD);
  assert.match(fs.readFileSync(log().at(-1).file, "utf8"), /It is used on this computer from now on/);
  assert.match(learned().did[0].text, /better instructions/); assert.match(learned().did[0].more, /too few cases/);
  const used = w.asked;
  keep(c(7, "nobody", { said: "work", brief: "another text" }));
  await learn(w);
  assert.equal(w.asked, used, "within a week nothing is asked");
  assert.deepEqual([undo(), textOf("judge") === OLD, learned().using], [["Judge"], true, []]);
  const file = here("briefs/log.jsonl"), age = () => fs.writeFileSync(file, log().map((l) => JSON.stringify({ ...l, at: new Date(Date.now() - 8 * 86400000).toISOString() }) + "\n").join(""));
  age(); fs.rmSync(here("cases/judge/c7.json"));
  assert.equal(toLearn(), false, "nothing new since the last search");
  keep(c(7, "nobody", { said: "work" }));
  await learn(w);
  assert.equal(textOf("judge"), OLD, "a text that was taken back isn't put in again");
}));

test("nothing is asked when no case is wrong, a run is going on, the limits are short, uv is missing, or it is off", async () => {
  const none = async (cs, w, mode) => home(async () => { keep(...cs); await learn(w); assert.deepEqual([w.asked, log(), better("judge")], [0, [], null]); }, mode);
  await none(SIX.map((x) => ({ ...x, answer: answer(x.labels[0].right, x.id.slice(1)) })), world());
  await none(SIX.map((x) => ({ ...x, brief: "an older text" })), world());
  await none(SIX.slice(0, 3), world());
  await none(SIX, world(undefined, { running: async () => true }));
  await none(SIX, world(undefined, { pick: async () => { throw new Error("less than 50%"); } }));
  await none(SIX, world(undefined, { project: () => undefined }));
  await none(SIX, world(undefined, { program: undefined, engine: () => { throw new Error("no uv"); } }));
  await none(SIX, world(), "off");
  await home(async () => { keep(...SIX); assert.equal(toLearn(), true); }, "ask");
});

test("a run uses the better text, and MnM's own when that changed, is off, or the file is broken", async () => {
  const args = { goal: "g".repeat(3000), contract: "C\n", acceptance: ["one", "two"], log: "P1 ${goal} fails\n", branch: "b", dropped: [{ file: "f", reason: "r" }], doubts: ["d"] }, real = judge(args);
  await home(async () => {
    assert.equal(reword("judge", inUse(), args, real), real);
    put("judge", GOOD);
    const used = JSON.parse(JSON.stringify(inUse()));
    assert.deepEqual(hashes(used), { judge: hashOf(GOOD) });
    assert.equal(reword("judge", used, args, real), real.replace("That is all you do now.", "Luck counts."), "what code adds behind stays");
    const again = { ...args, known: true }, short = judge(again);
    assert.equal(reword("judge", used, again, short), short);
    assert.equal(reword("judge", undefined, args, real), real, "a run from before this");
    const file = here("briefs/judge.json"), good = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const bad of [{ ...good, old: "0" }, { ...good, text: GOOD.replace("${log}", "") }, { ...good, text: 3 }]) { fs.writeFileSync(file, JSON.stringify(bad)); assert.equal(inUse().judge.text, undefined); }
    fs.writeFileSync(file, "{");
    assert.deepEqual(hashes(inUse()), { judge: HAD });
  });
  await home(async () => { put("judge", GOOD); assert.equal(textOf("judge"), OLD); }, "off");
});

test("the old brief comes back when it gets right what the new one gets wrong, and not for one unlucky answer", () => home(async () => {
  const bad = c(8, "work", { said: "test", brief: hashOf(GOOD) });
  const start = () => { put("judge", GOOD); keep(bad); };
  start();
  const both = world(() => false); await learn(both);
  assert.deepEqual([textOf("judge") === GOOD, both.asked], [true, 1], "the old one is wrong too");
  await learn(both); assert.equal(both.asked, 1, "looked at once");
  start();
  const luck = world(() => true); await learn(luck);
  assert.deepEqual([textOf("judge") === GOOD, luck.asked], [true, 5]);
  start();
  const w = world((p) => !p.includes("Luck counts.")); await learn(w);
  assert.deepEqual([textOf("judge") === OLD, w.asked, log().at(-1).why], [true, 4, "c8"]);
  assert.match(learned().did[0].text, /old instructions back/);
}));
