// Do the tests notice anything? Flips one operator on a changed line and runs them again. If they still pass, nothing checks that line.
import fs from "node:fs";
import path from "node:path";
import { capCommand } from "./cap.mjs";
import { detect, isTest } from "./gates.mjs";
import { git, sh } from "./shell.mjs";
import { inTurn } from "./slots.mjs";

const FLIPS = [
  [/ >= /, " > "], [/ <= /, " < "], [/ > /, " >= "], [/ < /, " <= "],
  [/ === /, " !== "], [/ !== /, " === "], [/ == /, " != "], [/ != /, " == "],
  [/ && /, " || "], [/ \|\| /, " && "], [/ and /, " or "], [/ or /, " and "],
  [/ \+ /, " - "], [/ - /, " + "], [/ \* /, " / "], [/ \/ /, " * "], [/ \/\/ /, " / "],
  [/\btrue\b/, "false"], [/\bfalse\b/, "true"], [/\bTrue\b/, "False"], [/\bFalse\b/, "True"], [/\bif not /, "if "],
];
const CODE = /\.([cm]?[jt]sx?|py|go|rs)$/;
const NOT_LOGIC = /^\s*(import\b|\*|\/\*|\/\/|#)/; // imports and comments
const blank = (s) => "\0".repeat(s.length);
/** Hides strings and comments, so only code is flipped. */
const mask = (l, py) => l.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, blank).replace(py ? /#.*$/ : /\/\/.*$/, blank); // in Python // divides

/** Every flip of one line. A number goes up by one, but only where nothing else can be flipped. */
function flipLine(line, py) {
  const m = mask(line, py);
  const out = FLIPS.flatMap(([re, to]) => { const hit = re.exec(m); return hit ? [{ at: hit.index, from: hit[0], to }] : []; });
  if (out.length || !/[=([]|\breturn\b/.test(m)) return out;
  const num = /(?<![\w.$-])\d{1,9}(?![\w.])/.exec(m);
  return num ? [{ at: num.index, from: num[0], to: String(Number(num[0]) + 1) }] : [];
}

export function flips(diff) {
  const out = [];
  let file = "", n = 0;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) file = l.slice(6);
    else if (l.startsWith("@@")) n = Number(/\+(\d+)/.exec(l)[1]);
    else if (l.startsWith("+")) {
      const line = l.slice(1);
      if (!isTest(file) && CODE.test(file) && !NOT_LOGIC.test(line)) out.push(...flipLine(line, file.endsWith(".py")).map((f) => ({ file, n, ...f })));
      n++;
    }
  }
  return out;
}

/** Summarizes mutation testing effectiveness: kill rate, killed/survived counts, and surviving line descriptions. */
export function mutationReport(alive, total) {
  const survived = alive.length, tested = Math.max(survived, Number(total) || 0), killed = Math.max(0, tested - survived);
  const score = tested > 0 ? Math.round((killed / tested) * 1000) / 10 : null;
  return { killed, survived, total: tested, score, survivors: alive };
}

/** Runs mutation testing and returns `{ killed, survived, total, score, survivors }`. */
export async function scoreMutations(dir, base, extra = [], { tries = 16, budget = 45000 } = {}) {
  const cmds = [...detect(dir).checks.filter((c) => c.name === "test"), ...extra].map((c) => c.cmd);
  const all = flips(await git(dir, "diff", "-U0", `${base}..HEAD`));
  if (!cmds.length || !all.length) return mutationReport([], 0);
  const res = await inTurn(() => tryAll(dir, cmds, all, tries, budget, true));
  return mutationReport(res.alive, res.tested);
}

/** Lines no test notices, at most 8. Gives up on slow tests: this is a hint for the reviewers, not a gate. */
export async function survivors(dir, base, extra = [], { tries = 16, budget = 45000 } = {}) {
  const cmds = [...detect(dir).checks.filter((c) => c.name === "test"), ...extra].map((c) => c.cmd);
  const all = flips(await git(dir, "diff", "-U0", `${base}..HEAD`));
  if (!cmds.length || !all.length) return [];
  return inTurn(() => tryAll(dir, cmds, all, tries, budget)); // one turn for all of it: the clock below must not count waiting
}

async function tryAll(dir, cmds, all, tries, budget, withCounts = false) {
  await git(dir, "checkout", "-q", "--", "."); // in case an earlier try was cut off halfway
  const t0 = Date.now();
  const passes = async (timeout) => {
    for (const c of cmds) {
      const capped = capCommand(c, dir);
      if (!(await sh(capped.cmd, dir, { timeout, env: capped.env })).ok) return false;
    }
    return true;
  };
  if (!(await passes(budget / 4))) return withCounts ? { alive: [], tested: 0 } : [];
  // Python and others reuse a compiled file when size and second look the same, so every write gets a time of its own.
  let clock = 0;
  const put = (p, text) => {
    fs.writeFileSync(p, text);
    clock = Math.max(clock + 2, Math.ceil(Date.now() / 1000));
    fs.utimesSync(p, clock, clock);
  };
  const once = Date.now() - t0, every = Math.max(1, all.length / tries), alive = [];
  let tested = 0;
  for (let i = 0; i < all.length && alive.length < 8 && Date.now() - t0 + once < budget; i += every) {
    const f = all[Math.floor(i)], p = path.join(dir, f.file);
    const src = fs.readFileSync(p, "utf8"), lines = src.split("\n"), line = lines[f.n - 1];
    lines[f.n - 1] = line.slice(0, f.at) + f.to + line.slice(f.at + f.from.length);
    tested++;
    try {
      put(p, lines.join("\n"));
      if (await passes(Math.max(5000, once * 4))) alive.push(`${f.file}:${f.n} (${f.from.trim()} to ${f.to.trim()}) ${line.trim().slice(0, 100)}`);
    } finally { put(p, src); }
  }
  return withCounts ? { alive, tested } : alive;
}
