// The Wildcard's parts without a run: its prompt, who wins, its settings, and how git takes over or keeps its build.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { lacking } from "../mnm/able.mjs";
import { DEFAULTS, checkSettings, merge } from "../mnm/config.mjs";
import { WILDCARD_PROMPT, compareBuild, formatPoint, hasIdea, scoreGate } from "../mnm/wildcard.mjs";
import { model } from "./helpers.mjs";
import { git, put, repo, tmp } from "./repos.mjs";

process.env.MNM_HOME = path.join(tmp, "home");
const { adopt, branch, keepBranch, mark, unbranch } = await import("../mnm/repo.mjs");
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));

test("the prompt is short and says what makes a bold idea worth a try", () => {
  const text = fs.readFileSync(new URL("../mnm/wildcard.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(Buffer.byteLength(text) < 3600, `${Buffer.byteLength(text)} bytes`);
  assert.equal(WILDCARD_PROMPT, text.trim());
  for (const must of ["`idea`", "`whyBetter`", "`disprove`", "`cheapTest`", "tests/evil/", "Never disagree just to be different", "never persuasion"]) assert.ok(WILDCARD_PROMPT.includes(must), must);
});

test("an idea is text, and what it leaves out doesn't show", () => {
  assert.deepEqual([null, undefined, {}, { idea: " \n" }, { idea: 3 }, { idea: "x" }].map(hasIdea), [false, false, false, false, false, true]);
  const p = formatPoint({ idea: " Drop the cache ", whyBetter: "half the code", disprove: "", cheapTest: "time it" });
  assert.deepEqual({ ...p, text: "" }, { from: "Wildcard", stance: "refine", about: "a bold alternative", text: "" });
  assert.equal(p.text, "Drop the cache\nWhy it could be much better: half the code\nThe cheapest test: time it");
  assert.match(formatPoint({ idea: "x", disprove: "a slower run" }).text, /wrong: a slower run/);
  assert.equal(formatPoint(null).text, "");
});

const ok = (name, passed) => ({ name, ok: true, ...(passed != null && { counts: { passed, failed: 0 } }) });
const bad = (name, failing, passed) => ({ name, ok: false, known: false, failing: failing && Array.from({ length: failing }, (_, i) => `t${i}`), ...(passed != null && { counts: { passed, failed: failing ?? 0 } }) });
const gate = (...results) => ({ ok: results.every((r) => r.ok || r.known), results });
const lint = ok("lint"), own = ok("test", 5);

test("a gate in numbers", () => {
  assert.deepEqual(scoreGate(gate(lint, bad("test", 2, 3), ok("harsh tests", 4))),
    { allOk: false, staticOk: true, testOk: false, testPassed: 3, testFailed: 2, harshOk: true, harshPassed: 4, harshFailed: 0, hasHarsh: true });
  assert.deepEqual(scoreGate(gate({ ...bad("lint", 1), known: true })),
    { allOk: true, staticOk: true, testOk: true, testPassed: null, testFailed: null, harshOk: false, harshPassed: null, harshFailed: null, hasHarsh: false });
  const two = scoreGate(gate(ok("test", 5), bad("test", 1, 2)));
  assert.deepEqual([two.testOk, two.testPassed, two.testFailed], [false, 7, 1], "two languages, two checks called test");
});

test("only checks and counts decide which build stays, and the Wildcard's has to be strictly better", () => {
  const who = (safe, wild) => { const r = compareBuild(safe, wild); assert.ok(r.reason); return r.tie ? "tie" : r.winner; };
  const hard = (failing, passed) => gate(lint, own, bad("harsh tests", failing, passed)), all = gate(lint, own, ok("harsh tests", 3));
  assert.deepEqual(compareBuild(all, all), { winner: "safe", tie: true, reason: "Both builds passed every check and hidden test" });
  for (const none of [null, undefined, {}, { ok: true }]) assert.deepEqual(compareBuild(all, none), { winner: "safe", tie: false, reason: "Wildcard produced no checked build" });
  assert.equal(who(hard(1, 2), { ok: false, results: [] }), "safe", "nothing was checked");
  assert.equal(who(hard(1, 2), all), "wildcard");
  assert.equal(who(all, hard(1, 2)), "safe");
  // A better score on the hidden tests never pays for something broken.
  assert.equal(who(hard(2, 1), gate(bad("lint", 1), own, ok("harsh tests", 3))), "safe");
  assert.equal(who(hard(2, 1), gate(lint, bad("test", 1, 4), ok("harsh tests", 3))), "safe");
  assert.equal(who(gate(bad("lint", 1), own), gate(lint, bad("test", 1))), "safe");
  assert.equal(who(gate(bad("lint", 1), bad("test", 1, 4)), gate(lint, bad("test", 1, 4))), "wildcard");
  assert.deepEqual(compareBuild(hard(2, 1), hard(1, 2)), { winner: "wildcard", tie: false, reason: "Wildcard passed 2 hidden tests vs 1 for the safe build" });
  assert.equal(compareBuild(hard(1, 2), hard(2, 1)).reason, "Wildcard passed 1 hidden test vs 2 for the safe build");
  assert.equal(who(hard(3), hard(1)), "wildcard", "no counts of what passed: fewer failures");
  assert.equal(who(hard(1, 2), hard(3)), "safe");
  assert.equal(who(hard(2, 1), hard(null)), "safe", "nothing to compare");
  assert.equal(who(hard(2, 1), hard(2, 1)), "safe");
  const tests = (failing, passed) => gate(lint, bad("test", failing, passed), bad("harsh tests", 1, 1));
  assert.equal(who(tests(1, 4), gate(lint, own, bad("harsh tests", 1, 1))), "wildcard");
  assert.equal(who(tests(2, 3), tests(1, 4)), "wildcard");
  assert.equal(who(tests(2), tests(3)), "safe");
  assert.equal(who(tests(3), tests(2)), "wildcard");
});

test("the Wildcard is on, thinks at medium and has nobody picked; the panel may change that", () => {
  assert.deepEqual([DEFAULTS.wildcard, DEFAULTS.roles.wildcard, DEFAULTS.council.effort], [true, [], { quick: "medium", wildcard: "medium" }]);
  checkSettings({ wildcard: false, roles: { wildcard: ["gemini-4-neon"] } });
  for (const wrong of [{ wildcard: "no" }, { roles: { wildcard: "gemini-4-neon" } }, { roles: { wildcard: [1] } }]) assert.throws(() => checkSettings(wrong), /Wrong value for/);
});

test("a run only needs an AI for the Wildcard when the user picked one that will be asked", () => {
  const models = [model("c:claude-opus-5-5"), model("c:claude-sonnet-5-5")];
  const say = (over) => lacking({ config: merge(DEFAULTS, { mode: "build", ...over }), models, all: models });
  const gone = { roles: { wildcard: ["gone"] } };
  assert.equal(say({}), null);
  assert.match(say(gone), /^No AI for the Wildcard is switched on/);
  for (const off of [{ ...gone, wildcard: false }, { ...gone, straight: true }, { roles: { wildcard: ["claude-opus-5-5"] } }]) assert.equal(say(off), null);
});

test("a build is taken over whole: its files, nothing else, one commit on top, and what git ignores stays", async () => {
  const root = repo({ "a.js": "1", "gone.js": "1", ".gitignore": "node_modules/" }), main = await branch(root, "w1", "main", "HEAD"), at = (f) => path.join(main.dir, f);
  git(root, "checkout", "-qb", "bold"); git(root, "rm", "-q", "gone.js"); put(root, { "a.js": "bold", "lib/new.js": "2" }); git(root, "commit", "-qm", "bold");
  const bold = git(root, "rev-parse", "HEAD");
  put(main.dir, { "a.js": "safe", "safe.js": "3" }); git(main.dir, "commit", "-qm", "safe");
  const safe = git(main.dir, "rev-parse", "HEAD");
  fs.writeFileSync(at("left.txt"), "x"); fs.writeFileSync(at("a.js"), "half done");
  fs.mkdirSync(at("node_modules")); fs.writeFileSync(at("node_modules/x.js"), "x");
  assert.deepEqual(await adopt(main.dir, bold, "Take the Wildcard's build"), { ok: true, problem: "" });
  assert.equal(git(main.dir, "rev-parse", "HEAD^{tree}"), git(root, "rev-parse", `${bold}^{tree}`));
  assert.deepEqual([git(main.dir, "rev-parse", "HEAD~1"), git(main.dir, "log", "-1", "--format=%s"), git(main.dir, "status", "--porcelain")], [safe, "Take the Wildcard's build", ""]);
  assert.deepEqual(["safe.js", "gone.js", "left.txt", "lib/new.js", "node_modules/x.js"].map((f) => fs.existsSync(at(f))), [false, false, false, true, true]);
  // The same again changes nothing, and what isn't a commit leaves everything as it was.
  const head = git(main.dir, "rev-parse", "HEAD");
  assert.equal((await adopt(main.dir, bold, "again")).ok, true);
  const no = await adopt(main.dir, "nothing", "no");
  assert.ok(!no.ok && no.problem);
  assert.deepEqual([git(main.dir, "rev-parse", "HEAD"), git(main.dir, "status", "--porcelain")], [head, ""]);
});

test("a build that tied is kept on a branch of the run, and a second time moves it", async () => {
  const root = repo({ "a.js": "1" }), one = git(root, "rev-parse", "HEAD");
  assert.equal(await keepBranch(root, "w2", "wildcard", one), "mnm/w2/wildcard");
  put(root, { "a.js": "2" }); git(root, "commit", "-qm", "two");
  await keepBranch(root, "w2", "wildcard", "HEAD");
  assert.equal(git(root, "rev-parse", "mnm/w2/wildcard"), git(root, "rev-parse", "HEAD"));
  await assert.rejects(keepBranch(root, "w2", "wildcard", "nothing"));
});

test("a copy of the run is taken away with its branch, and the start mark is a kept branch like the others", async () => {
  const root = repo({ "a.js": "1" }), copy = await branch(root, "w3", "wildcard", "HEAD");
  assert.ok(fs.existsSync(copy.dir));
  await unbranch(root, copy);
  assert.equal(fs.existsSync(copy.dir), false);
  assert.equal(git(root, "branch", "--list", "mnm/w3/*"), "");
  await unbranch(root, copy); // twice changes nothing
  assert.equal(await mark(root, "w3", "HEAD"), "mnm/w3/start");
});
