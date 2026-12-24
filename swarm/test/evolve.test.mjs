// A better brief for one role: what it needs to start, what it spends, and that only a text that really won is called better. No model is asked.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { improve } from "../app/improve.mjs";
import { roleOf } from "../mnm/improve/cases.mjs";
import { asker, command, evolve, fewest, GEPA, lacks, pick, split, tooFew, verdict, write } from "../mnm/improve/evolve.mjs";
import { onPath } from "../mnm/models/direct.mjs";
import { folder, model, withHome } from "./helpers.mjs";

const role = roleOf("judge"), OLD = role.text(), GOOD = OLD.replace("That is all you do now.", "Luck counts.");
const c = (i, right) => ({ id: `c${i}`, role: "judge", run: "r", at: `2026-12-24T08:0${i}:00Z`, model: "m", slots: { goal: "g", contract: "c", acceptance: "a", log: `CASE${i} fails` }, more: "", read: "code", labels: [{ test: `P${i} x`, right, proof: "it ran again" }], answer: { wrongTests: [], broken: [] } });
const ALL = [c(1, "work"), c(2, "test"), c(3, "nobody"), c(4, "work"), c(5, "test"), c(6, "nobody")];
const answer = (right, i) => ({ wrongTests: right === "test" ? [{ file: "f", test: `P${i} x`, reason: "" }] : [], broken: right === "work" ? ["x"] : [], where: [] });
/** A model that gets "nobody" wrong unless its brief says so, and writes `next` when it is asked for a new brief. */
const world = (next = GOOD, rule = (text, x) => x.labels[0].right !== "nobody" || text.includes("Luck counts.")) => {
  const seen = { write: [], answer: 0 };
  return { seen, ask: async (kind, prompt) => {
    if (kind === "write") { seen.write.push(prompt); return { text: `\`\`\`\n${next}\n\`\`\`` }; }
    seen.answer++;
    const i = Number(/CASE(\d)/.exec(prompt)[1]), x = ALL[i - 1], real = x.labels[0].right;
    return { output: answer(rule(prompt, x) ? real : "work", i) };
  } };
};
/** Stands in for GEPA: one round, as evolve.py speaks. It writes down nothing and asks for one new text. */
const ENGINE = `
import readline from "node:readline";
const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator](), next = async () => { const l = await lines.next(); if (l.done) process.exit(3); return JSON.parse(l.value); };
const ask = (x) => { console.log(JSON.stringify(x)); return next(); }, job = await next(), found = [{ text: job.text, score: 0 }];
await ask({ op: "score", text: job.text, cases: job.held });
if ((await ask({ op: "more" })).more) {
  const { rows } = await ask({ op: "score", text: job.text, cases: job.train.slice(0, job.batch) });
  const { text } = await ask({ op: "write", prompt: job.template.replace("<curr_param>", job.text).replace("<side_info>", rows.map((r) => r.feedback).join("\\n")) });
  const fresh = text.replace(/^\`\`\`\\n|\\n\`\`\`$/g, "");
  await ask({ op: "score", text: fresh, cases: job.train.slice(0, job.batch) });
  const held = (await ask({ op: "score", text: fresh, cases: job.held })).rows;
  found.push({ text: fresh, score: held.reduce((n, r) => n + r.score, 0) / held.length });
}
console.log(JSON.stringify({ op: "end", found })); process.exit(0);`;
const fake = () => [process.execPath, path.join(folder({ "engine.mjs": ENGINE }), "engine.mjs")];

test("too few cases, or only one sort of answer, and it doesn't start", () => {
  assert.match(tooFew(ALL.slice(0, 4)), /^2 more cases are needed: there are 4/);
  assert.match(tooFew(Array.from({ length: 6 }, (_, i) => c(i, "work"))), /same right answer \(work\)/);
  assert.equal(tooFew(ALL), null);
  const { train, held } = split(ALL, new Set(["c3", "c6"]));
  assert.deepEqual([train.length, held.length, train.filter((x) => held.includes(x)).length], [3, 3, 0]);
  assert.ok(train.some((x) => x.id === "c3") && held.some((x) => x.id === "c6"), "what is wrong now is on both sides");
});

test("with enough cases some take no part in finding the text, and it has to win on those too", async () => {
  const many = Array.from({ length: 9 }, (_, i) => c(i + 1, ["nobody", "work", "test"][i % 3])), wrong = new Set(["c1", "c4", "c7"]), parts = split(many, wrong);
  assert.deepEqual(["train", "held", "confirm"].map((k) => [parts[k].length, parts[k].filter((x) => wrong.has(x.id)).length]), [[3, 1], [3, 1], [3, 1]]);
  assert.deepEqual([split(many, new Set(["c1", "c4"])).confirm, split(many.slice(0, 8), wrong).confirm], [[], []]);
  const kept = parts.confirm.find((x) => wrong.has(x.id)).id, asked = [];
  const run = (lucky) => evolve(role, many, { calls: 40, program: fake, ask: async (kind, p) => {
    if (kind === "write") { asked.push(p); return { text: `\`\`\`\n${GOOD}\n\`\`\`` }; }
    const i = Number(/CASE(\d)/.exec(p)[1]), real = many[i - 1].labels[0].right;
    return { output: answer(real !== "nobody" || (p.includes("Luck counts.") && !(lucky && `c${i}` === kept)) ? real : "work", i) };
  } });
  const good = await run(false), luck = await run(true);
  assert.deepEqual([good.state, good.split.confirm.length, luck.state, luck.sure], ["won", 3, "not shown", false]);
  assert.ok(good.used <= 40);
  assert.ok(!asked[0].includes(`P${kept.slice(1)} x`));
});

test("a text has to keep its slots and the words that code reads", () => {
  assert.equal(lacks(role, OLD), null);
  assert.match(lacks(role, OLD.replace("${log}", "")), /\$\{log\} has to be in it exactly once/);
  assert.match(lacks(role, `${OLD} \${goal}`), /\$\{goal\}/);
  assert.match(lacks(role, `${OLD} \${user}`), /nobody fills in \$\{user\}/);
  assert.match(lacks(role, OLD.replaceAll("wrongTests", "bad")), /"wrongTests" is missing/);
  assert.match(lacks(role, OLD.replace("# Contract", "# What was agreed")), /headings/);
});

test("winning takes a case that was wrong twice in three and is right three times, and none may be lost", () => {
  const m = (o) => new Map(Object.entries(o)), two = ALL.slice(0, 2), of = (was, now) => verdict(two, m(was), m(now)).ok;
  assert.equal(of({ c1: [0, 0, 1], c2: [1] }, { c1: [1, 1, 1], c2: [1] }), true);
  assert.equal(of({ c1: [0, 0, 1], c2: [1] }, { c1: [1, 1, 0], c2: [1] }), false, "right only sometimes");
  assert.equal(of({ c1: [0, 1, 1], c2: [1] }, { c1: [1, 1, 1], c2: [1] }), false, "it was only wrong once");
  assert.equal(of({ c1: [0, 0, 0], c2: [1] }, { c1: [1, 1, 1], c2: [0, 0, 1] }), false, "another one is lost");
  assert.equal(of({ c1: [0, 0, 0], c2: [1] }, { c1: [1, 1, 1] }), false, "not tried on everything");
});

test("a better text is found, proven and written down, and nothing is put in", () => withHome({}, async () => {
  const w = world(), r = await evolve(role, ALL, { calls: 40, ask: w.ask, program: fake });
  assert.deepEqual([r.state, r.text, r.won.sort(), r.lost], ["won", GOOD, ["c3", "c6"], []]);
  assert.equal(r.used, w.seen.answer + 1, "each question to a model is counted");
  assert.ok(r.used <= 40);
  assert.match(w.seen.write[0], /WRONG on "P\d x"[^]*The work was not broken/);
  assert.ok(!w.seen.write[0].includes("P6 x"), "what is held back is never shown to the one who writes");
  const text = fs.readFileSync(await write(role, ALL, r, { judge: "m", write: "m" }), "utf8");
  assert.match(text, /is better on these cases/); assert.match(text, /\+.*Luck counts\./); assert.match(text, /choosing \| nobody \| wrong, wrong, wrong \| right, right, right/);
  assert.match(text, /too few cases to hold some back/); assert.match(text, /## The old text[^]*## The new text/); assert.doesNotMatch(text, /characters longer/);
}));

test("no win is claimed for a text that loses a case, lacks a slot, or came when nothing was wrong", async () => {
  const run = (w, calls = 40) => evolve(role, ALL, { calls, ask: w.ask, program: fake });
  const worse = await run(world(GOOD, (t, x) => (t.includes("Luck counts.") ? x.id !== "c2" : x.labels[0].right !== "nobody")));
  assert.deepEqual([worse.state, worse.lost], ["not shown", ["c2"]]);
  const w = world(OLD.replace("${log}", "")), r = await run(w);
  assert.equal(r.state, "nothing better");
  assert.equal(w.seen.answer, 6 + 4, "a text that code can't use costs no question");
  assert.equal((await run(world(GOOD, () => true))).state, "nothing to win");
});

test("the budget holds, one missing answer is asked for again, and a limit ends it", async () => {
  for (const calls of [fewest(6), fewest(6) + 5]) { const r = await evolve(role, ALL, { calls, ask: world().ask, program: fake }); assert.ok(r.used <= calls); assert.equal(r.state, "won"); }
  let n = 0;
  const w = world(), shaky = async (...a) => { if (++n === 2) throw new Error("no answer"); return w.ask(...a); };
  assert.equal((await evolve(role, ALL, { calls: 40, ask: shaky, program: fake })).state, "won");
  await assert.rejects(evolve(role, ALL, { calls: 40, program: fake, ask: async () => { throw Object.assign(new Error("weekly limit"), { limit: true }); } }), /weekly limit/);
  await assert.rejects(evolve(role, ALL, { calls: 40, program: fake, ask: async (k, p) => { if (k === "write") throw new Error("gone"); return w.ask(k, p); } }), /gone/, "a failure in the middle of the search ends it");
});

test("models are asked through T3 Code under one title, a limit is remembered, and low quota stops it", () => withHome({}, async () => {
  const seen = [], m = model("claudeAgent:claude-opus", 80), ask = asker(m, role, "proj", async (...a) => { seen.push(a); return { output: {}, text: "x" }; });
  await ask("answer", "p"); await ask("write", "q");
  assert.deepEqual(seen.map(([, p, o]) => [p, o.project, o.title, !!o.schema]), [["p", "proj", "MnM: a better brief for the Judge", true], ["q", "proj", "MnM: a better brief for the Judge", false]]);
  await assert.rejects(asker(m, role, "proj", async () => { throw new Error("You've hit your weekly limit"); })("answer", "p"), (e) => e.limit === true);
  assert.ok(fs.existsSync(path.join(process.env.MNM_HOME, "paused.json")));
  assert.equal((await pick(null, { models: [m], aa: {}, record: {} })).id, m.id);
  for (const name of [null, "claude-opus"]) await assert.rejects(pick(name, { models: [model("claudeAgent:claude-opus", 8)], aa: {}, record: {} }), /less than 20%/);
}));

test("the command says what is missing, refuses the Questioner, and is known to improve", () => withHome({}, async () => {
  assert.match(await command(["judge"]), /^NOT STARTED\. 6 more cases are needed: there are 0/);
  await assert.rejects(command(["questioner"]), /Socrates/);
  await assert.rejects(improve(["nonsense"], {}), /evolve <role>/);
}));

const uvx = onPath("uvx"), here = uvx && spawnSync(uvx, ["-q", "--python", "3.12", "--from", `gepa==${GEPA}`, "python", "-c", "import gepa"], { timeout: 120000 }).status === 0;
test("GEPA itself finds it, through evolve.py", { skip: !here && "no uvx or no network here" }, async () => {
  assert.ok(fs.existsSync(fileURLToPath(new URL("../mnm/improve/evolve.py", import.meta.url))));
  const w = world(), r = await evolve(role, ALL, { calls: 40, ask: w.ask });
  assert.deepEqual([r.state, r.text], ["won", GOOD]);
  assert.ok(r.used <= 40);
  assert.match(w.seen.write[0], /## Feedback\nWRONG on[^]*No longer than it is now/);
});
