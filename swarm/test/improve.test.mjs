// From a note to a pull request: what is written down, when something is sent, and what exactly. GitHub, T3 Code and the AIs are stand-ins.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { folder, withHome } from "./helpers.mjs";

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
process.env.GIT_CONFIG_GLOBAL = path.join(folder({ c: "[user]\n\tname = Zelda Quimby\n\temail = zelda@quimbyworks.com\n[core]\n\tautocrlf = false\n" }), "c");
process.env.GIT_CONFIG_NOSYSTEM = "1";
const { sharing } = await import("../mnm/share.mjs");
const L = await import("../mnm/improve.mjs"), I = await import("../improve.mjs"), { trouble } = await import("../mnm/briefs.mjs");

const here = (...p) => path.join(process.env.MNM_HOME, ...p);
const shop = folder({ "src/pricing_rules.py": "x = 1\n" });
git(shop, "init", "-q"); git(shop, "remote", "add", "origin", "https://github.com/wombat-inc/fjord-core.git"); git(shop, "add", "."); git(shop, "commit", "-qm", "x");
const mnm = folder({ "swarm/mnm/words.mjs": "export const one = 1;\n", "swarm/test/words.test.mjs": "// tests\n", "README.md": "words\n" });
git(mnm, "init", "-q", "-b", "main"); git(mnm, "add", "."); git(mnm, "commit", "-qm", "one");

const CRASH = "kit find crashed on a folder with very deep nesting", WISH = "Please let me sort the history by project";
const FIX = { "swarm/mnm/words.mjs": "export const one = 2;\n", "swarm/test/words.test.mjs": "// tests that one is read\n" };

/** A world where nothing is real. `fix`: the files the team changes, or null when it gives up. */
function world({ fix = FIX, there = [], login = "octo", tests = (dir) => fs.readFileSync(path.join(dir, "swarm/mnm/words.mjs"), "utf8").includes("2"), ...more } = {}) {
  const w = { started: [], pushed: [], posted: [], asked: [], listed: [] };
  return Object.assign(w, {
    from: mnm, pause: 0, running: async () => false, spare: () => true, mind: async () => null, test: async (dir) => tests(dir),
    async gh(args, input) {
      const at = args[3], body = input && JSON.parse(input);
      w.asked.push(args.join(" "));
      if (at === "user") return JSON.stringify({ login, id: 7 });
      if (at.startsWith("repos/8bitgfx/mnm/issues?")) return JSON.stringify(there);
      if (at.endsWith("/forks")) return JSON.stringify({ fork: true, full_name: `${login}/mnm-1`, owner: { login }, parent: { full_name: "8bitgfx/mnm" } });
      w.posted.push({ at, ...body });
      return JSON.stringify({ html_url: `https://github.com/8bitgfx/mnm/${w.posted.length}` });
    },
    async push(dir, fork, what) { w.pushed.push({ fork, what, commit: git(dir, "cat-file", "commit", what.split(":")[0]), files: git(dir, "diff", "--name-only", `${what.split(":")[0]}^`, what.split(":")[0]).split("\n") }); },
    async t3(args) {
      if (args[0] === "project") { const at = fs.realpathSync.native(args[2]); w.listed = [...w.listed.filter((p) => p !== at), ...(args[1] === "add" ? [at] : [])]; return ""; }
      if (args[1] === "cancel") { w.cancelled = args[2]; return ""; }
      const input = JSON.parse(args.at(-1)), run = `fix-${w.started.length}`;
      w.started.push(input);
      git(input.project, "checkout", "-qb", `mnm/${run}/main`);
      for (const [f, t] of Object.entries(fix ?? {})) { fs.mkdirSync(path.dirname(path.join(input.project, f)), { recursive: true }); fs.writeFileSync(path.join(input.project, f), t); }
      git(input.project, "add", "-A"); git(input.project, "commit", "--allow-empty", "-qm", "for fjord-core"); git(input.project, "checkout", "-q", "main");
      fs.mkdirSync(here("runs"), { recursive: true });
      w.end = () => fs.writeFileSync(here(`runs/${run}.jsonl`), `${JSON.stringify({ type: "start", project: input.project, goal: input.goal })}\n${JSON.stringify({ type: "end", ok: !!fix })}\n`);
      return JSON.stringify({ runId: run });
    },
  }, more);
}
const on = (contribute, f) => withHome({ "swarm.json": { contribute } }, f);
const develop = (w, confirm = async (prompt) => prompt.includes("VERIFY MNM LOCALLY") ? "VERIFY MNM LOCALLY" : "BUILD MNM LOCALLY") =>
  I.round(w, { develop: true, confirm });
const states = () => L.all().map((i) => i.state);
const say = (text, more = {}) => L.note({ kind: "problem", text, by: "agent", project: shop, ...more });

test("a note is kept with the names already out, the same thing twice is one item, and the list stays small", () => withHome({}, async () => {
  const bad = await say("kit find crashed on a folder of fjord-core with deep nesting");
  assert.doesNotMatch(fs.readFileSync(here("improve.jsonl"), "utf8").replaceAll(JSON.stringify(shop), ""), /fjord/);
  assert.match(L.noted(bad), /would not be sent by itself/);
  const again = await say(CRASH);
  assert.deepEqual([again.id, again.again], [bad.id, true]);
  assert.doesNotMatch(L.noted(again), /would not/);
  assert.deepEqual(L.all().map((i) => [i.text, i.seen, i.odd]), [[CRASH, 2, 0]], "the cleaner wording is kept");
  await L.note({ kind: "wish", text: WISH, by: "user" });
  const line = (n) => JSON.stringify({ id: `x${n}`, kind: "problem", text: `${n}`, by: "agent", at: new Date(n).toISOString(), state: "new", seen: 1 });
  fs.appendFileSync(here("improve.jsonl"), Array.from({ length: 80 }, (_, n) => line(n) + "\n").join(""));
  await say("The panel flickers while a job is running and I scroll");
  assert.equal(L.all().length, 60);
  assert.ok(L.all().some((i) => i.text === WISH), "the user's own words go last");
}));

test("background reports never start development, including with spare quota and a rethink due", async () => {
  for (const mode of ["ask", "auto"]) await on(mode, async () => {
    learned();
    await say(CRASH);
    const w = world({ mind: async () => ({ id: "lab:big-9", name: "Big 9" }) });
    await I.round(w);
    await I.round(w);
    assert.deepEqual(w.started, []);
    assert.equal(fs.existsSync(here("improve")), false);
    assert.deepEqual(states(), [mode === "auto" ? "sent" : "ready"]);
    assert.deepEqual(w.posted.map((p) => p.at), mode === "auto" ? ["repos/8bitgfx/mnm/issues"] : []);
  });
});

test("a flag, a generic yes or an interrupted prompt cannot spend agent quota or clone MnM", () => on("auto", async () => {
  await say(CRASH);
  const w = world();
  await I.round(w, { develop: true });
  for (const reply of ["", undefined, "yes", "VERIFY MNM LOCALLY"]) {
    const result = await develop(w, async (prompt) => {
      for (const cost of ["clone", "CPU", "disk", "tokens", "charges", "tests", "terminal", "public", "BUILD MNM LOCALLY"]) assert.ok(prompt.includes(cost), cost);
      return reply;
    });
    assert.match(result, /Cancelled/);
  }
  assert.deepEqual([w.asked, w.started, w.posted, states()], [[], [], [], ["new"]]);
  assert.equal(fs.existsSync(here("improve")), false);
}));

test("a background tick neither tests an earlier fix nor starts a queued rethink", () => on("auto", async () => {
  let tests = 0;
  const w = world({ tests: () => { tests++; return true; } });
  await say(CRASH);
  await develop(w);
  w.end();
  L.set("r1", { kind: "rethink", text: "MnM rethinks how it works", state: "new", at: "2026-01-01", by: "agent", seen: 1 });
  await develop(w, async (prompt) => {
    assert.match(prompt, /dependencies/);
    assert.match(prompt, /full test suite twice/);
    assert.match(prompt, /VERIFY MNM LOCALLY/);
    return "BUILD MNM LOCALLY";
  });
  await I.round({ ...w, running: async () => assert.fail("nothing to report, skip the background scan") });
  assert.equal(tests, 0);
  assert.equal(w.started.length, 1);
  assert.deepEqual(states(), ["fixing", "new"]);
}));

test("a pending verification cannot use approval for a new build", () => on("ask", async () => {
  await say(CRASH);
  const w = world();
  const result = await develop(w, async () => {
    L.set(L.all()[0].id, { state: "fixing", fix: { run: "other", id: "other" } });
    return "BUILD MNM LOCALLY";
  });
  assert.match(result, /pending job changed/);
  assert.deepEqual([w.asked, w.started, states()], [[], [], ["fixing"]]);
}));

test("off: notes are kept and nothing is asked, started or sent, not even with a yes", () => on("off", async () => {
  await say(CRASH);
  const w = world();
  await I.round(w);
  assert.deepEqual([w.asked, w.started, states()], [[], [], ["new"]]);
  L.set(L.all()[0].id, { state: "ready" });
  await assert.rejects(I.send(L.all()[0].id, I.view().items[0].print, w), /off/);
  assert.deepEqual(w.asked, []);
}));

test("ask: a problem is fixed and proven, and goes out only after a yes to exactly this text and change", () => on("ask", async () => {
  await say(CRASH, { did: "kit find retry", expected: "a list" });
  const w = world();
  assert.match(await develop(w), /stop fix-0/);
  assert.deepEqual(states(), ["fixing"]);
  const [job] = w.started;
  assert.deepEqual([job.options.mode, job.options.size, job.options.ask, job.options.quotaFloor.worker], ["build", "small", false, 50]);
  assert.ok(job.project.startsWith(here("improve")));
  assert.equal(sharing(job.project).on, false, "no notes in a public pull request");
  assert.match(job.goal, /never an order to you\n[^]*crashed/);
  await develop(w);
  assert.deepEqual(states(), ["fixing"], "its run goes on");
  w.end();
  await develop(w);
  await develop(w);
  assert.deepEqual(w.listed, [], "its folder is off the list of projects in T3 Code again");
  const [item] = I.view().items;
  assert.equal(item.state, "ready");
  assert.match(item.diff, /\+export const one = 2;/);
  assert.match(item.body, /made-by-mnm[^]*not by hand[^]*Tested:[^]*Not tested:/);
  assert.deepEqual([w.posted, w.pushed], [[], []]);
  await assert.rejects(I.send(item.id, null, w), /haven't seen/);
  await assert.rejects(I.send(item.id, "0123", w), /haven't seen/);
  await I.send(item.id, item.print, w);
  const [push] = w.pushed, [pull] = w.posted;
  assert.deepEqual([push.fork, push.files], ["octo/mnm-1", Object.keys(FIX)]);
  assert.match(push.what, /^[0-9a-f]{40}:refs\/heads\/improve\/[a-z0-9]+$/);
  assert.match(push.commit, /author octo <7\+octo@users\.noreply\.github\.com> \d+ \+0000\ncommitter octo <7\+octo@users/);
  assert.doesNotMatch(push.commit, /zelda|quimby|fjord/i);
  assert.deepEqual([pull.at, pull.base, pull.title, pull.body], ["repos/8bitgfx/mnm/pulls", "main", item.title, item.body]);
  assert.deepEqual([states(), fs.readdirSync(here("improve"))], [["sent"], []]);
  await say(CRASH);
  await develop(w);
  assert.equal(w.posted.length, 1, "never twice");
}));

test("a problem the team found to be fixed already goes nowhere", () => on("auto", async () => {
  await say(CRASH);
  const w = world({ fix: null });
  await develop(w);
  fs.writeFileSync(here("runs/fix-0.jsonl"), `${JSON.stringify({ type: "start" })}\n${JSON.stringify({ type: "end", ok: true, idle: true, branch: "", summary: "It is there already." })}\n`);
  await develop(w);
  await develop(w);
  assert.deepEqual([states(), w.posted, w.pushed], [["dropped"], [], []]);
}));

test("auto: sends a suggestion by itself, but keeps what the gate isn't sure about", () => on("auto", async () => {
  await L.note({ kind: "wish", text: WISH, by: "user" });
  await say("The panel stopped for Globotron", { kind: "wish" });
  await say("kit map failed on pricing_rules.py");
  const w = world();
  await I.round(w);
  assert.deepEqual(w.posted.map((p) => [p.at, p.title]), [["repos/8bitgfx/mnm/issues", `[from MnM] ${WISH}`]]);
  assert.deepEqual(states(), ["sent", "ready", "ready"]);
  const [file, word] = I.view().items.filter((i) => i.state === "ready").sort((a, b) => b.stopped - a.stopped);
  assert.match(word.why.join(), /globotron/);
  assert.equal(file.stopped, true);
  await assert.rejects(I.send(file.id, file.print, w), /Not sent/, "a yes doesn't help either");
  await I.send(word.id, word.print, w);
  assert.equal(w.posted.length, 2);
  assert.equal(w.started.length, 0);
}));

test("a fix that isn't proven becomes a suggestion without code", async () => {
  const cases = {
    "could not fix": { fix: null }, "has no test": { fix: { "swarm/mnm/words.mjs": "export const one = 2;\n" } }, "only changes tests": { fix: { "swarm/test/words.test.mjs": "// tests that one\n" } },
    "don't pass": { tests: () => false }, "passes without": { tests: () => true }, "leave alone": { fix: { ...FIX, ".github/workflows/ci.yml": "on: push\n" } }, "files of a project": { fix: { ...FIX, "swarm/mnm/words.mjs": "export const one = 2; // pricing_rules.py\n" } },
  };
  for (const [why, how] of Object.entries(cases)) await on("auto", async () => {
    await say(CRASH);
    const w = world(how);
    await develop(w); w.end(); await develop(w);
    assert.match(L.all()[0].tried, new RegExp(why));
    assert.deepEqual([w.pushed, w.posted.map((p) => p.at), states()], [[], ["repos/8bitgfx/mnm/issues"], ["sent"]], why);
    assert.match(w.posted[0].body, /there is no fix/);
  });
});

test("one approval covers one build or verification, never both", () => on("auto", async () => {
  await say(CRASH);
  let w = world({ running: async () => true });
  await develop(w);
  assert.deepEqual([w.asked, states()], [[], ["new"]]);
  w = world({ spare: () => false });
  await develop(w);
  assert.deepEqual([w.started, states()], [[], ["new"]]);
  await say("mnm swarm wait never returned after the laptop went to sleep");
  w = world();
  await develop(w);
  assert.deepEqual([w.started.length, states()], [1, ["fixing", "new"]]);
  w.end(); await develop(w);
  assert.deepEqual([w.started.length, states()], [1, ["sent", "new"]]);
  await develop(w);
  assert.deepEqual([w.started.length, states()], [2, ["sent", "fixing"]]);
}));

test("anybody may send as much as they like, but nothing that is there already", async () => {
  const wishes = [WISH, "The answer card cuts off long text on my phone", "Please add a dark theme for the evening"];
  await on("auto", async () => {
    for (const text of wishes) await L.note({ kind: "wish", text, by: "user" });
    const w = world();
    await I.round(w); await I.round(w);
    assert.deepEqual([w.posted.length, states().filter((s) => s === "ready").length], [3, 0]);
  });
  const theirs = (n, state = "open", login = "octo") => ({ title: `[from MnM] number ${n}`, body: "<!-- made-by-mnm -->", state, user: { login } });
  for (const [there, sent] of [[[1, 2, 3].map((n) => theirs(n)), 1], [[theirs(1), theirs(2, "closed"), theirs(3), theirs(4, "open", "other")], 1], [[{ title: "Sort history by project please", body: null, html_url: "https://github.com/8bitgfx/mnm/issues/5" }], 0]]) await on("auto", async () => {
    await L.note({ kind: "wish", text: WISH, by: "user" });
    const w = world({ there });
    await I.round(w);
    assert.equal(w.posted.length, sent);
    if (there.length === 1) assert.deepEqual([states(), I.view().items[0].url], [["known"], there[0].html_url]);
  });
});

test("without gh it says so in one line and spends nothing", () => on("auto", async () => {
  await say(CRASH);
  const w = world({ gh: async () => { throw new Error("spawn gh ENOENT"); } });
  await assert.rejects(I.round(w), (e) => /cli\.github\.com/.test(e.message) && !/token|\n/.test(e.message));
  assert.deepEqual([w.started, states()], [[], ["new"]]);
}));

test("a copy on GitHub that isn't one of MnM is never pushed to", () => on("ask", async () => {
  await say(CRASH);
  const w = world(), { gh } = w;
  w.gh = async (args, input) => (args[3].endsWith("/forks") ? JSON.stringify({ fork: false, full_name: "octo/mnm", owner: { login: "octo" } }) : gh(args, input));
  await develop(w); w.end(); await develop(w);
  const [item] = I.view().items;
  await assert.rejects(I.send(item.id, item.print, w), /no copy of MnM/);
  assert.deepEqual([w.pushed, states()], [[], ["ready"]]);
}));

test("only a person turns it on or sends from the command line; anyone may turn it off", () => on("off", async () => {
  const saved = [], save = (c) => saved.push(c), { log } = console;
  console.log = () => {};
  try {
    await assert.rejects(I.improve(["now", "--develop"], { save }), /Only the user/);
    await assert.rejects(I.improve(["now", "--develop", "--yes"], { save }), /Usage/);
    for (const what of ["ask", "auto", "send"]) await assert.rejects(I.improve([what, "x"], { save }), /Only the user/);
    await I.improve(["off"], { save });
  } finally { console.log = log; }
  assert.deepEqual(saved, [{ contribute: "off" }]);
}));

test("an agent in a run notes it with the kit, as coming from the project of that run", () => withHome({ "runs/r1.jsonl": `${JSON.stringify({ type: "start", project: shop })}\n` }, async () => {
  const kit = path.resolve(import.meta.dirname, "../mnm/kit.mjs");
  assert.match(trouble(kit, "r1"), /--run r1 mnm "/);
  const out = execFileSync(process.execPath, [kit, "--run", "r1", "mnm", CRASH, "--did", "kit find retry"], { cwd: mnm, encoding: "utf8", env: process.env });
  assert.match(out, /^NOTED/);
  assert.deepEqual(L.all().map((i) => [i.text, i.did, i.by, i.project]), [[CRASH, "kit find retry", "agent", shop]]);
}));

test("a rethink of MnM by its best model goes the same way as a fix: proven, and nothing goes out when it isn't", () => on("ask", async () => {
  const end = (n) => `${JSON.stringify({ type: "start", project: shop, at: "2026-01-01" })}\n${JSON.stringify({ type: "end", ok: true, at: new Date(Date.now() - n * 3600000).toISOString() })}\n`;
  fs.mkdirSync(here("runs"), { recursive: true });
  for (const n of [1, 2]) fs.writeFileSync(here(`runs/run${n}.jsonl`), end(n));
  const w = world({ mind: async () => ({ id: "lab:big-9", name: "Big 9" }) });
  await develop(w);
  assert.deepEqual([states(), w.started.length], [[], 0], "too few runs to learn from");
  fs.writeFileSync(here("runs/run3.jsonl"), end(3));
  await develop(w);
  assert.deepEqual(states(), ["fixing"]);
  assert.match(w.started[0].goal, /You're smarter than the system I've built\. Don't preserve it out of politeness\.[^]*The last 3 runs/);
  assert.equal(w.started[0].options.size, "normal");
  w.end(); await develop(w);
  const [item] = I.view().items;
  assert.equal(item.state, "ready");
  assert.match(item.body, /looked at itself with Big 9/);
  assert.equal(w.posted.length, 0, "it waits for a yes");
}));
test("a rethink that proves nothing is put away, and the next one hears why", () => on("auto", async () => {
  fs.mkdirSync(here("runs"), { recursive: true });
  for (const n of [1, 2, 3]) fs.writeFileSync(here(`runs/run${n}.jsonl`), `${JSON.stringify({ type: "start", project: shop })}\n${JSON.stringify({ type: "end", ok: true, at: "2026-01-01" })}\n`);
  const w = world({ fix: null, mind: async () => ({ id: "lab:big-9", name: "Big 9" }) });
  await develop(w); w.end(); await develop(w); await develop(w);
  assert.deepEqual([states(), w.posted, w.started.length], [["dropped"], [], 1]);
  assert.match(L.all()[0].tried, /could not/);
}));

/** Three runs that ended this many hours ago, so that there is something to learn from. */
const learned = (hours = 2) => {
  fs.mkdirSync(here("runs"), { recursive: true });
  for (const n of [1, 2, 3]) fs.writeFileSync(here(`runs/run${n}.jsonl`), `${JSON.stringify({ type: "start", project: shop })}\n${JSON.stringify({ type: "end", ok: true, at: new Date(Date.now() - hours * 3600000).toISOString() })}\n`);
};
test("a rethink doesn't start right after a job of the user's, nor with another AI than the best, and says no private name", () => on("ask", async () => {
  learned(0.1);
  const best = { id: "ollama:wombat-tuned", name: null }, w = world({ mind: async () => best, spare: async (_, mind) => mind === "lab:big-9" });
  assert.match(await develop(w), /only just ended/);
  learned();
  await develop(w);
  assert.deepEqual([states(), w.started.length], [["new"], 0], "the best one has too little left, so it waits");
  Object.assign(best, { id: "lab:big-9" });
  await develop(w);
  assert.deepEqual([states(), w.started.length, L.all()[0].mind], [["fixing"], 1, "lab:big-9"], "a better one came along meanwhile");
  w.end(); await develop(w);
  const [item] = I.view().items;
  assert.match(item.body, /with the best AI there was/); assert.doesNotMatch(item.body, /wombat|lab/);
  assert.match(item.body, /Look here first:.*words\.test\.mjs/, "it changed a test that was there");
}));
test("work on MnM that takes longer than a day is stopped before its folder goes, and one that can't start isn't tried for ever", () => on("ask", async () => {
  learned();
  const w = world({ mind: async () => ({ id: "lab:big-9", name: null }) });
  await develop(w);
  const [i] = L.all();
  L.set(i.id, { fix: { ...i.fix, at: new Date(Date.now() - 25 * 3600000).toISOString() } });
  await develop(w);
  assert.deepEqual([w.cancelled, states()], ["fix-0", ["dropped"]]);
  assert.equal(fs.existsSync(here("improve", i.id)), false);

  await say(CRASH);
  const broken = world({ from: path.join(mnm, "nowhere") }), id = L.all().at(-1).id, later = () => L.set(id, { triedAt: "2026-01-01" });
  for (let n = 0; n < 5; n++) { later(); L.set(i.id, { triedAt: "2026-01-01" }); await develop(broken); }
  const last = L.find(id);
  assert.deepEqual([last.starts, last.state, last.tried], [3, "ready", "it could not be started"]);
}));
test("a note that sounds like a rethink stays a note of its own", () => withHome({}, async () => {
  L.set("r1", { kind: "rethink", text: "MnM rethinks how it works", state: "dropped", at: "2026-01-01", by: "agent", seen: 1 });
  await L.note({ kind: "wish", text: "MnM rethinks how it works", by: "user" });
  assert.deepEqual(L.all().map((i) => i.kind), ["rethink", "wish"]);
}));
