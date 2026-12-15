// Do the tests notice anything? Flips one operator on a changed line and runs them again. If they still pass, nothing checks that line.
import fs from "node:fs";
import path from "node:path";
import { detect, isTest } from "./gates.mjs";
import { git, sh } from "./shell.mjs";

const FLIPS = [[/ >= /, " > "], [/ <= /, " < "], [/ > /, " >= "], [/ < /, " <= "], [/ === /, " !== "], [/ !== /, " === "], [/ == /, " != "], [/ != /, " == "],
  [/ && /, " || "], [/ \|\| /, " && "], [/ and /, " or "], [/ or /, " and "], [/ \+ /, " - "], [/ - /, " + "], [/ \* /, " / "], [/ \/ /, " * "], [/ \/\/ /, " / "],
  [/\btrue\b/, "false"], [/\bfalse\b/, "true"], [/\bTrue\b/, "False"], [/\bFalse\b/, "True"], [/\bif not /, "if "]];
const blank = (s) => "\0".repeat(s.length);
/** Hides strings and comments, so only code is flipped. */
const mask = (l, py) => l.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, blank).replace(py ? /#.*$/ : /\/\/.*$/, blank); // in Python // divides

export function flips(diff) {
  const out = [];
  let file = "", n = 0;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) file = l.slice(6);
    else if (l.startsWith("@@")) n = Number(/\+(\d+)/.exec(l)[1]);
    else if (l.startsWith("+")) {
      const line = l.slice(1), m = mask(line, file.endsWith(".py")), had = out.length;
      if (!isTest(file) && /\.([cm]?[jt]sx?|py|go|rs)$/.test(file) && !/^\s*(import\b|\*|\/\*|\/\/|#)/.test(line)) {
        for (const [re, to] of FLIPS) { const hit = re.exec(m); if (hit) out.push({ file, n, at: hit.index, from: hit[0], to }); }
        const num = out.length === had && /[=([]|\breturn\b/.test(m) && /(?<![\w.$-])\d{1,9}(?![\w.])/.exec(m);
        if (num) out.push({ file, n, at: num.index, from: num[0], to: String(Number(num[0]) + 1) });
      }
      n++;
    }
  }
  return out;
}

/** Lines no test notices, at most 8. Gives up on slow tests: this is a hint for the reviewers, not a gate. */
export async function survivors(dir, base, extra = [], { tries = 16, budget = 45000 } = {}) {
  const cmds = [...detect(dir).checks.filter((c) => c.name === "test"), ...extra].map((c) => c.cmd);
  const all = flips(await git(dir, "diff", "-U0", `${base}..HEAD`));
  if (!cmds.length || !all.length) return [];
  await git(dir, "checkout", "-q", "--", "."); // in case an earlier try was cut off halfway
  const t0 = Date.now();
  const passes = async (timeout) => { for (const c of cmds) if (!(await sh(c, dir, { timeout })).ok) return false; return true; };
  if (!(await passes(budget / 4))) return [];
  // Python and others reuse a compiled file when size and second look the same, so every write gets a time of its own.
  let clock = 0;
  const put = (p, text) => { fs.writeFileSync(p, text); clock = Math.max(clock + 2, Math.ceil(Date.now() / 1000)); fs.utimesSync(p, clock, clock); };
  const once = Date.now() - t0, every = Math.max(1, all.length / tries), alive = [];
  for (let i = 0; i < all.length && alive.length < 8 && Date.now() - t0 + once < budget; i += every) {
    const f = all[Math.floor(i)], p = path.join(dir, f.file), src = fs.readFileSync(p, "utf8"), lines = src.split("\n"), line = lines[f.n - 1];
    lines[f.n - 1] = line.slice(0, f.at) + f.to + line.slice(f.at + f.from.length);
    try {
      put(p, lines.join("\n"));
      if (await passes(Math.max(5000, once * 4))) alive.push(`${f.file}:${f.n} (${f.from.trim()} to ${f.to.trim()}) ${line.trim().slice(0, 100)}`);
    } finally { put(p, src); }
  }
  return alive;
}
