// Runs a pytest or unittest suite as several at once, one for each test file: both use one core, however many there are.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { look } from "../computer/presence.mjs";
import { capCommand, runnerWorkers, spare } from "./cap.mjs";
import { WIDE } from "./narrow.mjs";
import { shared, topOf } from "./observe.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { git, sh } from "../basics/shell.mjs";

/** Settings with which a part of the suite isn't judged like the whole: a coverage limit, an early stop, or a split of its own. */
const WHOLE = /(?:^|[\s"'=[,])(?:-n\b|--numprocesses|--dist\b|--cov\b|--cov-|--maxfail|--exitfirst|-x\b|--lf\b|--ff\b|--sw\b|--stepwise)/;
const TESTS = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.\w+$|(^|\/)(test_[^/]+|[^/]+_test|conftest)\.\w+$/i, MUCH = 5e7;
/** Settings that change what a test run does, such as leaving tests out. */
export const STEER = ["PYTEST_ADDOPTS", "NODE_OPTIONS", "NODE_PATH", "PYTHONPATH"];
/** One name for the contents of all test files, what lies beside them and the settings of the project. Null when nobody can say. */
async function suiteId(dir) {
  const top = topOf(dir), h = crypto.createHash("sha256");
  let size = 0;
  for (const f of [...new Set((await git(top, "ls-files", "-co", "--exclude-standard", "-z")).split("\0"))].sort()) {
    if (!f || !(TESTS.test(f) || WIDE.test(f)) || !fs.existsSync(path.join(top, f))) continue;
    const text = fs.readFileSync(path.join(top, f));
    if ((size += text.length) > MUCH) return null;
    h.update(`${f}\0${text.length}\0`).update(text);
  }
  for (const k of STEER) h.update(`${k}=${process.env[k] ?? ""}\n`);
  return h.digest("hex").slice(0, 16);
}

/**
 * Side by side each file starts fresh, so what one test does to the next stays hidden: such a run may pass where the whole suite fails. It is only believed
 * for test files with which both once said the same. { off, agreed } for `cmd` and the tests as they are now, or null when that can't be told.
 */
export async function pactOf(dir, cmd) {
  const suite = await suiteId(dir).catch(() => null);
  if (!suite) return null;
  const rows = jsonLines(readText(shared(dir, "split.jsonl"))), at = path.relative(topOf(dir), path.resolve(dir)).replace(/\\/g, "/"), id = `${at}$ ${cmd}`, mine = rows.filter((r) => r.id === id && r.suite === suite);
  return { id, suite, off: rows.some((r) => r.op === "off"), agreed: mine.some((r) => r.op === "agreed") };
}
function remember(dir, pact, op) {
  try { const f = shared(dir, "split.jsonl"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, `${JSON.stringify({ op, id: pact.id, suite: pact.suite, at: Date.now() })}\n`); } catch {}
}
/** Compares both runs of the same tests and writes down what follows. Returns what has to be said, or "". */
export async function settle(dir, pact, parts, whole) {
  if (!pact || whole.late || ![0, 1].includes(whole.code) || await suiteId(dir).catch(() => null) !== pact.suite) return ""; // broken off, or the tests changed meanwhile: that says nothing
  if (parts.ok && whole.ok && !parts.shy) remember(dir, pact, "agreed");
  if (parts.ok === whole.ok && !parts.shy) return "";
  remember(dir, pact, "off");
  return `The test files gave another result side by side than all in one go, so this project's tests run in one go from now on. What counts is that run: ${whole.ok ? "passed" : "FAILED. Some test changes something for a later one"}.`;
}

/** How many at once: what one check may start when it is alone here (at most), and what it may have right now, beside others. */
export const lanes = () => runnerWorkers({ slots: 1, free: Infinity, now: "away" }); // also when the user goes away meanwhile
const fair = () => runnerWorkers({ free: Infinity });
/**
 * Says when the next file may start: no more than this check's share of the cores, which grows when others are done, and past two only while memory is left. How much a file needs shows when it runs, so they start a
 * moment apart and free memory is looked at each time, which uses all of it without a guess that is wrong for most projects.
 */
export function door({ share = fair, free = os.freemem, keep = spare(), apart = 200, every = 500 } = {}) {
  let inside = 0, before = Promise.resolve();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  return {
    enter: () => (before = before.then(async () => { void look(); while (inside >= share() || (inside >= 2 && free() < keep)) { await wait(every); void look(); } if (inside++ >= 2) await wait(apart); })),
    leave: () => { inside--; },
  };
}

const DISCOVER = /^(python3?) -m unittest discover -s (\w+)$/;
/** For a unittest suite the same command for one of its files, or null when it isn't one that can be taken apart. */
export const perFile = (cmd) => (DISCOVER.test(cmd) ? (f) => `${cmd} -p ${path.posix.basename(f)}` : null);
/** Python that finds the tests as unittest does and prints their files the way pytest does. Only signs that both shells leave alone. */
const LIST = "import sys,os,unittest as u;w=lambda s:[t for x in s for t in (w(x) if isinstance(x,u.TestSuite) else [x])];a=w(u.defaultTestLoader.discover('DIR'));[print(os.path.relpath(sys.modules[type(t).__module__].__file__)+': 1') for t in a];print(len(a),'tests collected')";

/** The test files `cmd` runs with how many tests each has, as pytest or unittest itself lists them. Null when that isn't sure. */
async function filesIn(dir, cmd, env) {
  const own = DISCOVER.exec(cmd);
  const r = await sh(own ? `${own[1]} -c "${LIST.replace("DIR", own[2])}"` : `${cmd} --collect-only -q`, dir, { timeout: 120000, env }), files = new Map();
  if (!r.ok) return null;
  for (const l of r.out.split(/\r?\n/)) {
    const m = /^(\S+\.py)(?:::.*|: (\d+))$/.exec(l);
    if (!m) continue;
    const f = m[1].replace(/\\/g, "/");
    if (!/^[\w@+][\w@+./-]*$/.test(f)) return null; // it goes on a command line
    files.set(f, (files.get(f) ?? 0) + Number(m[2] ?? 1));
  }
  const said = /(\d+) tests? collected/.exec(r.out)?.[1], sum = [...files.values()].reduce((a, b) => a + b, 0);
  if ((own && !said) || (said && Number(said) !== sum) || [...files.keys()].some((f) => !fs.existsSync(path.join(dir, f)))) return null;
  // unittest is told a file's name, not its folder.
  return own && new Set([...files.keys()].map((f) => path.posix.basename(f))).size < files.size ? null : files;
}

/**
 * The result of the pytest or unittest command `cmd` like `sh` gives it, with its files run side by side, or null when it has to run as one. `only(file)`
 * is the same command for one file. What fails has to run once more alone, because tests that share a port or a file get in each other's way here:
 * the caller does that, or this with `again`. `shy` are the files that passed then. Whether to believe a pass at all: `pactOf`.
 */
export async function sideBySide(dir, cmd, only, { hear, most = lanes(), timeout, longest, env, again = false } = {}) {
  if (most < 2 || ["pyproject.toml", "pytest.ini", "tox.ini", "setup.cfg"].some((f) => /addopts/.test(readText(path.join(dir, f))) && WHOLE.test(readText(path.join(dir, f)).split("addopts")[1].slice(0, 600))) || WHOLE.test(process.env.PYTEST_ADDOPTS ?? "")) return null;
  const files = await filesIn(dir, cmd, env), own = DISCOVER.test(cmd);
  if (!files || files.size < 2) return null;
  const todo = [...files].sort((a, b) => b[1] - a[1]), total = todo.reduce((n, [, k]) => n + k, 0), done = [];
  let ran = 0;
  const took = [], gate = door(), shy = [];
  const one = (file) => { const capped = capCommand(`${only(file)}${own ? "" : " -p no:cacheprovider"}`, dir); return sh(capped.cmd, dir, { timeout, most: longest, env: { ...capped.env, ...env } }); };
  await Promise.all(Array.from({ length: Math.min(most, todo.length) }, async () => {
    while (todo.length) {
      await gate.enter();
      if (!todo.length) { gate.leave(); break; }
      const [file, tests] = todo.shift(), t0 = Date.now();
      done.push({ file, ...await one(file).finally(gate.leave) });
      took.push({ file, seconds: Math.round((Date.now() - t0) / 1000) });
      hear?.(`[${Math.floor(((ran += tests) / total) * 100)}%]`);
    }
  }));
  if (again) for (const [i, r] of done.entries()) if (r.code === 1) { done[i] = { file: r.file, ...await one(r.file) }; if (done[i].ok) shy.push(r.file); }
  // unittest says how many it ran. Another number than it found means that the files need each other.
  if (own && done.reduce((n, r) => n + Number(/^Ran (\d+) tests? in /m.exec(r.out)?.[1] ?? 0), 0) !== total) return null;
  const codes = done.map((r) => r.code), odd = codes.find((c) => ![0, 1, 5].includes(c)); // 5: every test of that file was left out
  const code = odd !== undefined ? odd : codes.includes(1) ? 1 : codes.every((c) => c === 5) ? 5 : 0, late = done.some((r) => r.late);
  // What failed comes last, where whoever reads the end of it looks.
  return { ok: code === 0 && !late, code, ...(late && { late }), ...(shy.length && { shy }), split: true, took: took.sort((a, b) => b.seconds - a.seconds).slice(0, 5), out: done.sort((a, b) => Number(!a.ok) - Number(!b.ok)).map((r) => r.out).join("\n") };
}
