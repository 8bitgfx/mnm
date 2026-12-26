// What the swarm tests share: scripted agents, real git projects and a home of their own.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tempDir } from "./helpers.mjs";
import path from "node:path";
import { install } from "./fake-t3.mjs";

/** Spelled in full: on GitHub's Windows the temp folder is a short name (RUNNER~1) that git writes out. */
export const tmp = fs.realpathSync.native(tempDir("mnm-e2e-"));
process.env.MNM_HOME = path.join(tmp, "home");
process.env.T3CODE_HOME = path.join(tmp, "t3"); // not the data of the person who runs this, which may be gigabytes
process.env.MNM_T3_CACHES = path.join(tmp, "caches");
process.env.MNM_CHECKS ??= "64"; // stand-in runs are timed without the limit on checks across jobs
process.env.MNM_PROCESSES ??= "off"; // no stand-in starts any, and each look takes half a second
process.env.MNM_HARDWARE ??= "4 CPU threads"; // nobody looks for a graphics card in each run
process.env.MNM_HEADROOM ??= "0"; // and without waiting for free CPU and memory
process.env.MNM_SLOT_COOLDOWN ??= "0";
process.env.MNM_T3 = path.join(import.meta.dirname, "fake-cli.mjs"); // so that no test ever reaches the real T3 Code
fs.mkdirSync(process.env.MNM_T3_CACHES, { recursive: true });
// npm only to run a project's scripts takes a second of start-up for each check: fake-npm.mjs does the same at once.
process.env.MNM_FAKE_NPM = path.join(tmp, "bin");
fs.mkdirSync(process.env.MNM_FAKE_NPM);
const fakeNpm = path.join(import.meta.dirname, "fake-npm.mjs");
fs.writeFileSync(path.join(tmp, "bin", "npm.cmd"), `@"${process.execPath}" "${fakeNpm}" %*\r\n`);
fs.writeFileSync(path.join(tmp, "bin", "npm"), `#!/bin/sh\nexec "${process.execPath}" "${fakeNpm}" "$@"\n`, { mode: 0o755 });
process.env.PATH = `${process.env.MNM_FAKE_NPM}${path.delimiter}${process.env.PATH}`;
process.env.MNM_SLOT_WAIT = "50"; // a check that waits for its turn looks again soon, instead of every second
/** For a test that talks to its own server on this computer. */
export const localFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => { if (/^http:\/\/127\.0\.0\.1:/.test(url)) return localFetch(url, o); throw new Error("no network in tests"); };
export const provider = (id, models, more = {}) => fs.writeFileSync(path.join(process.env.MNM_T3_CACHES, `${id}.json`), JSON.stringify({ enabled: true, status: "ready", instanceId: id, ...more, models: models.map((slug) => ({ slug, capabilities: { optionDescriptors: [{ id: "effort", type: "select", options: ["low", "medium", "high", "max"].map((id) => ({ id })) }] } })) }));
provider("claude", ["claude-opus-5-5", "claude-sonnet-5-5"]);
provider("google", ["gemini-4-neon"]);
provider("open", ["deepseek-flash-free"]);

export const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
let n = 0;
export function project() {
  const d = path.join(tmp, `p${++n}`);
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ type: "module", scripts: { test: "node --test", lint: "node --check src/a.js" } }));
  fs.mkdirSync(path.join(d, "src")); fs.writeFileSync(path.join(d, "src/a.js"), "export const a = 1;\n");
  fs.mkdirSync(path.join(d, "test")); fs.writeFileSync(path.join(d, "test/a.test.js"), "import test from 'node:test'; test('a', () => {});\n");
  git(d, "init", "-q", "-b", "main"); git(d, "config", "core.autocrlf", "false"); git(d, "add", "-A");
  git(d, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "first");
  return d;
}
export const task = (id, o = {}) => ({ id, title: id, instructions: `write ${id}`, files: [`src/${id}.js`], needs: [], difficulty: "easy", model: "", ...o });
export const write = (dir, f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
/** A hidden test file. It quotes the goal every stand-in run has, as code drops the ones that quote no promise. */
export const evilTest = (body) => `// Promise: "Add numbers"\nimport test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { add } from '../../src/add.js';\n${body}\n`;

const DEFAULT_CONTEXT = "We are ready to add numbers, and your preference decides how results are shown.";
const normQuestion = (q) => ({
  context: q.context ?? DEFAULT_CONTEXT,
  question: q.question,
  ...(q.choices ? { choices: q.choices } : {}),
});
const candidateIds = (brief) => [...String(brief ?? "").matchAll(/^(\d+)\. Context:/gm)].map((m) => Number(m[1]));

/** The agents of a small job that goes well, with some of them replaced. */
export function script(over = {}) {
  const hasSized = "_questions" in over;
  const defaultLead = () => ({
    summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"],
    lanes: [{ id: "core", title: "Core", goal: "add", tasks: [task("add")] }],
    ...(!hasSized && { questions: [{ context: DEFAULT_CONTEXT, question: "Round?", choices: ["No", "Yes"] }] }),
  });
  const leadFn = over.lead ?? defaultLead;
  const attach = (v) => (v && hasSized && !("questions" in v) ? { ...v, questions: over._questions } : v);
  const strip = (v) => { if (!v) return v; const { questions: _, ...rest } = v; return { ...rest, rulings: [] }; };
  const base = {
    dispatcher: () => ({ size: "small", why: "One file.", reasoning: "high" }),
    vet: ({ brief }) => ({ verdicts: candidateIds(brief).map((n) => ({ n, keep: true, reason: "user preference" })) }),
    examine: () => ({}), kept: () => ({}), answer: () => ({ answer: "I measured it." }),
    settle: (c) => { const r = leadFn(c); return r && typeof r.then === "function" ? r.then(strip) : strip(r); },
    look: () => ({ found: [] }),
    breaker: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5)); test('big', () => assert.equal(add(40, 2), 42));")); return { worktree: dir, summary: "tests", command: "node --test tests/evil/add.test.js" }; },
    check: () => ({ verdicts: [] }), stuck: () => ({}), confirm: () => ({ verdicts: Array.from({ length: 20 }, (_, i) => ({ n: i + 1, real: false, reason: "It is gone." })) }),
    judge: () => ({ wrongTests: [], broken: ["add is missing"] }),
    reviewer: () => ({ verdict: "PASS", findings: [] }),
    wildcard: () => ({}), try: ({ dir }) => ({ result: "unclear", found: "", worktree: dir }), ideas: () => ({ ideas: [] }), sherlock: () => ({}), aristotle: () => ({ gaps: [] }), relevant: () => ({ fits: [] }),
    work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "add works" }; },
    change: () => ({}),
    librarian: () => ({ cards: [], page: "" }),
    ...over,
    lead: (c) => { const r = leadFn(c); return r && typeof r.then === "function" ? r.then(attach) : attach(r); },
  };
  return (c) => (base[c.name] ?? base[c.name.split(" ")[0]] ?? base.work)(c);
}
/** A Dispatcher who picks this size, and optional Lead preference questions. Spread it into the agents. */
export const sized = (size, questions = [], reasoning = "high") => ({
  dispatcher: () => ({ size, why: "Because.", reasoning }),
  _questions: questions.map(normQuestion),
});
/** The events of the latest run. */
export const lastRun = () =>
  fs.readFileSync(path.join(process.env.MNM_HOME, "runs", `run-${n}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
/** One run on a new project (or `o.dir`), with these agents and answers. */
export async function swarm(over, answers, o = {}) {
  fs.mkdirSync(process.env.MNM_HOME, { recursive: true });
  fs.writeFileSync(path.join(process.env.MNM_HOME, "swarm.json"), JSON.stringify({ mode: "build", simple: false, showAndTell: false, smallTests: true, ...o.config }));
  const t3 = install({ agents: script(over), answers, replay: o.replay, onSleep: o.onSleep });
  await import(`../mnm-swarm.ts?${++n}`);
  const dir = o.dir ?? project();
  if (o.fit) delete process.env.MNM_FIT; else process.env.MNM_FIT = "off"; // the runs of one test file say nothing about each other
  o.before?.(`run-${n}`);
  const out = await t3.run({ project: dir, goal: "Add numbers", ...(o.options ? { options: o.options } : {}), ...o.payload }, `run-${n}`);
  return { out, t3, dir, events: lastRun(), names: t3.seen.map((s) => s.name), show: (f) => git(dir, "show", `${out.branch}:${f}`) };
}
