// The gate before anything is made public: every test here tries to get something private past it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { folder } from "./helpers.mjs";

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
process.env.GIT_CONFIG_GLOBAL = path.join(folder({ c: "[user]\n\tname = Zelda Quimby\n\temail = zelda@quimbyworks.com\n[core]\n\tautocrlf = false\n" }), "c");
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.VERY_API_KEY = "plainlookingvalue";
process.env.MNM_HOME = folder({});
const P = await import("../mnm/improve/privacy.mjs");

const CODE = "export const settle = (list) => list.filter((one) => one.open).map((one) => one.price)";
const shop = path.join(folder({
  "Wombat Traders/fjord-ledger/package.json": { name: "@wombat/fjord-ledger" },
  "Wombat Traders/fjord-ledger/src/orderMatcher.ts": `${CODE}\n// the list is sorted by the time it was last used\n`,
  "Wombat Traders/fjord-ledger/src/pricing_rules.py": "x = 1\n",
  "Wombat Traders/fjord-ledger/.gitignore": ".env\n",
  "Wombat Traders/fjord-ledger/.env": "STRIPE=correct horse battery\n",
}), "Wombat Traders/fjord-ledger");
git(shop, "init", "-q"); git(shop, "remote", "add", "origin", "git@github.com:wombat-inc/fjord-core.git"); git(shop, "add", "."); git(shop, "commit", "-qm", "x");
const log = (project, goal) => JSON.stringify({ type: "start", project, goal }) + "\n";
fs.mkdirSync(path.join(process.env.MNM_HOME, "runs"));
fs.writeFileSync(path.join(process.env.MNM_HOME, "runs/a.jsonl"), log(shop, "Match every open order with the best price before the market closes"));
const k = await P.known(shop);

/** What the gate says about a text as somebody typed it. */
const judge = async (text, known = k) => { const { text: t, cut } = P.clean(text, known); return { text: t, ...(await P.check(t, known, { cut })) }; };
const held = (r) => r.stop.length + r.unsure.length > 0;

test("a plain report about MnM goes through as it is", async () => {
  for (const t of [
    "kit find crashed with a stack overflow on a folder with very deep nesting. Expected a list or a clear error message",
    "The panel flickers whenever I scroll while a job is running, and the stop button jumps",
    "mnm swarm wait never returned after the laptop went to sleep",
    "Please add a dark theme, and let me sort the history by project",
    "The answer card cuts off long text on my phone",
    "Nothing was saved: the result had no draft, although over three million tokens were spent",
    "The run ended early; all work was lost, and the cost was clearly wrong",
  ]) {
    const r = await judge(t);
    assert.deepEqual([r.stop, r.unsure], [[], []], t);
    assert.equal(r.text, t);
  }
});

test("a code or key of letters and digits in turns waits for the user, however short its letter runs", async () => {
  for (const t of ["The server refused the password a9f3c2d8e1b7a4f6 twice", "The login failed with the code x7k9q2m4z8", "A worker printed 4f9a1c7e2b8d5a3f6e0c9b4d1a7f2e8c and stopped"]) assert.ok(held(await judge(t)), t);
  const plain = await judge("The panel shows sha256 and win32 for python3 and utf8 on x86_64 after 0.3.21");
  assert.ok(!plain.unsure.some((u) => /code or a key/.test(u)), plain.unsure.join());
});

test("names of people, companies, projects and repos are taken out, however they are written", async () => {
  for (const t of [
    "fjord-ledger", "Fjord Ledger", "fjord_ledger", "fjordLedger", "FJORD LEDGER", "f-j-o-r-d ledger", "ｆｊｏｒｄ-ledger", "fjo\u200brd-ledger", "fjord-core", "wombat-inc", "Wombat Traders", "@wombat",
    "Zelda", "Quimby", "zelda.quimby", "quimbyworks", os.userInfo().username.length > 2 && !["user", "runner", "root"].includes(os.userInfo().username.toLowerCase()) ? os.userInfo().username : "Zelda",
  ]) {
    const r = await judge(`The panel stopped while it showed ${t} in the list`);
    assert.doesNotMatch(r.text, /fjord|wombat|zelda|quimby/i, t);
    assert.ok(held(r), `still for the user to see: ${t}`);
  }
});

test("keys, mail, links, addresses and folders are taken out", async () => {
  const key = ["ghp", "a1B2".repeat(9)].join("_");
  for (const t of [
    key, "password=hunter2hunter2", "plainlookingvalue", "correct horse battery", "someone@corp.example.com", "https://git.corp.internal/team/thing", "git@git.corp.internal:team/thing.git",
    "www.corp-thing.com/page", "10.20.30.40", "C:\\Users\\jo\\work\\thing.txt", "/home/jo/work/thing.txt", "\\\\server7\\share\\thing", "fe80:1:2:3:4:5:6:7",
  ]) {
    const { text } = await judge(`The panel printed ${t} and stopped`);
    for (const part of ["a1B2", "hunter2", "plainlooking", "horse", "corp", "team/thing", "10.20", "jo", "server7", "fe80"]) assert.ok(!new RegExp(`(?<![a-z])${part.replace(/[.]/g, "\\.")}`, "i").test(text), `${t} -> ${text}`);
  }
  assert.match((await judge("See https://github.com/8bitgfx/mnm/issues/12 for more")).text, /8bitgfx\/mnm\/issues\/12/);
});

test("files and code of a project are refused, also for the user to say yes to", async () => {
  for (const t of ["kit map failed on orderMatcher.ts", "kit map failed on the order matcher", "it broke in pricing_rules.py", `kit squeezed this badly: ${CODE}`, "kit printed: list is sorted by the time it was last used"]) {
    const r = await judge(t);
    assert.ok(r.stop.length, t);
  }
});

test("what it can't place is held: unknown words, other alphabets, encoded text, numbers, code, the goal of a run", async () => {
  for (const t of [
    "The panel stopped for Globotron", "the job about zebrafish genomes never ended", "Панель остановилась", "The pаnel stopped", "הפאנל נתקע", "It printed ZmpvcmQtbGVkZ2Vy and stopped", "it printed regdel drojf",
    "call me on 054 123 45 67", "order 99120045 was lost", "it ran if (a) { b(); } twice", "total = price; return total", "it ran a=1 first", "stop;go", "I asked it to match every open order with the best price and it stopped",
  ]) assert.ok(held(await judge(t)), t);
});

test("the name of a run says nothing to anybody else, so it is left out", async () => {
  fs.mkdirSync(path.join(process.env.MNM_HOME, "runs"), { recursive: true });
  const file = path.join(process.env.MNM_HOME, "runs/98ebc7cabb4f.jsonl");
  fs.writeFileSync(file, "");
  try {
    const r = await judge("Asking for help started run 98ebc7cabb4f, and stop could not find it");
    assert.equal(r.text, "Asking for help started a run, and stop could not find it"); assert.ok(!held(r));
    assert.ok(held(await judge("it printed 98ebc7cabb40 and stopped")), "one that is no run of ours is still held");
  } finally { fs.rmSync(file); }
});

test("nobody is called and nothing is linked on GitHub", async () => {
  const { text } = await judge("@octocat fixes #12\n\n<img src=x> ![a](https://evil.example/x.png)\n# Title");
  assert.doesNotMatch(text, /@|#\d|<|evil|\n/);
});

test("a project that is gone, or a folder without git, can't be compared, so it is held", async () => {
  const r = await judge("The panel stopped", await P.known(path.join(shop, "gone")));
  assert.deepEqual([r.stop, r.unsure.length], [[], 1]);
});

test("a project with an everyday name doesn't make that word a secret, and MnM's own copy isn't private", async () => {
  const at = path.join(folder({ "notes/README.md": "x" }), "notes");
  git(at, "init", "-q"); git(at, "remote", "add", "origin", "");
  for (const repo of ["mnm", "MNM-Singularity"]) {
    git(at, "remote", "set-url", "origin", `https://github.com/8bitgfx/${repo}.git`);
    assert.equal((await judge("kit find and the notes stopped", await P.known(at, { all: false }))).text, "kit find and the notes stopped", repo);
  }
});

// ---- a change to the code

/** A small MnM with one commit, and a second one with these files. */
function change(files, also = () => {}) {
  const dir = folder({ "swarm/mnm/basics/words.mjs": "export const one = 1;\n", "swarm/test/words.test.mjs": "// tests\n", "README.md": "MnM and some words\n" });
  git(dir, "init", "-q"); git(dir, "add", "."); git(dir, "commit", "-qm", "one");
  const base = git(dir, "rev-parse", "HEAD");
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }
  also(dir);
  git(dir, "add", "-A"); git(dir, "commit", "-qm", "fjord-ledger two");
  return [dir, base, git(dir, "rev-parse", "HEAD")];
}
const W = "swarm/mnm/basics/words.mjs";

test("a clean change passes", async () => {
  const r = await P.checkDiff(...change({ [W]: "export const one = 2; // so that the list is read once\n", "swarm/test/words.test.mjs": "// tests that one is read once\n" }), k);
  assert.deepEqual([r.stop, r.unsure], [[], []]);
});

test("a change with anything of the user's in it is refused", async () => {
  for (const line of [
    "// seen in fjord-ledger", "const fjordLedger = 1;", "// by Zelda", "// C:/Users/jo/work/x", "// /home/jo/work", "// someone@corp.com", "// see https://git.corp.internal/x", `const t = "${["ghp", "a1B2".repeat(9)].join("_")}";`,
    CODE, "import { x } from './orderMatcher.ts';", "// plainlookingvalue", "// a\u202eb", "// 10.20.30.40",
  ]) assert.ok((await P.checkDiff(...change({ [W]: `export const one = 2;\n${line}\n` }), k)).stop.length, line);
  assert.ok((await P.checkDiff(...change({ [W]: "export const one = 2;\n// for Globotron\n" }), k)).unsure.length, "an unknown name is held");
  assert.ok((await P.checkDiff(...change({ "swarm/mnm/fjord-ledger.mjs": "export const one = 2;\n" }), k)).stop.length, "in a file name");
});

test("agents don't change checks, permissions, the updater, the gate, the Questioner, or what can't be read", async () => {
  await Promise.all([
    ".github/workflows/ci.yml", ".claude/settings.json", "swarm/app/update.mjs", "swarm/mnm/computer/versions.mjs", "swarm/app/server.mjs", "swarm/test/server.test.mjs", "swarm/mnm/basics/vault.py", "swarm/app/setup.mjs", "swarm/app/improve.mjs", "swarm/mnm/improve/privacy.mjs", "swarm/mnm/basics/scrub.mjs", "swarm/mnm/agents/briefs.mjs",
    "swarm/test/privacy.test.mjs", "package.json", "swarm/package-lock.json", "swarm/panel.html", "bin/mnm.mjs", "AGENTS.md",
  ].map(async (f) => assert.match((await P.checkDiff(...change({ [f]: "one\n" }), k)).stop.join(), /leave alone/, f)));
  const stops = async (...a) => (await P.checkDiff(...change(...a), k)).stop.join();
  assert.match(await stops({}, (d) => fs.rmSync(path.join(d, "swarm/test/words.test.mjs"))), /removes/);
  assert.match(await stops({ "swarm/mnm/a.mjs": Buffer.from([0, 1, 2, 0]) }), /isn't text/);
  assert.match(await stops({ [W]: "const one = 1;\n".repeat(500) }), /more than 400/);
  assert.match(await stops({}, (d) => { const id = git(d, "hash-object", "-w", "README.md"); git(d, "update-index", "--add", "--cacheinfo", `120000,${id},swarm/mnm/link.mjs`); git(d, "commit", "-qm", "link"); git(d, "checkout", "-q", "--", "."); fs.writeFileSync(path.join(d, "x.md"), "one\n"); }), /not a plain file/);
});

test("a change never touches the Questioner, also outside the prompts, nor the prompts and settings, but a check may be fixed", async () => {
  const wide = async (...a) => (await P.checkDiff(...change(...a), k)).stop.join();
  assert.match(await wide({ "swarm/mnm/agents/briefs.mjs": "export const one = 2;\n" }), /leave alone/);
  assert.match(await wide({ [W]: "export const one = 2; // the Questioner reads it once\n" }), /Questioner/);
  // Also without his name on the line: how often he may ask, and what he is told.
  for (const line of ["const TURNS = { user: 1, lead: 1 };", "const one = B.why({ answer });", "export const Ask = one;"]) assert.match(await wide({ [W]: `${line}\n` }), /Questioner/, line);
  for (const f of ["swarm/mnm/checks/gates.mjs", "swarm/mnm/run/repo.mjs"]) assert.equal(await wide({ [f]: "export const one = 2;\n" }), "", f);
  for (const f of ["swarm/mnm/improve/improve.mjs", "swarm/mnm/improve/privacy.mjs", "swarm/mnm/basics/config.mjs", "swarm/panel.html"]) assert.match(await wide({ [f]: "one\n" }), /leave alone/, f);
});
