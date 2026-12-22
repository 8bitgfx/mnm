// What was built and learned in the user's other projects, for the Helper who looks things up. Only those MnM has worked on, and it only reads.
import fs from "node:fs";
import path from "node:path";
import * as C from "./code.mjs";
import { home } from "./config.mjs";
import { flat, own, stands } from "./notes.mjs";
import { projects } from "./runs.mjs";
import { git } from "./shell.mjs";
import { stems } from "./words.mjs";

const MOST = 12; // projects, the latest first
const LEARNED = new Set(["decision", "deadend", "gotcha", "result", "experiment"]);

/** The repository behind a folder, the same for every copy of it. Null when there is none. */
const repoOf = async (dir) => {
  try { return fs.realpathSync.native(path.resolve(dir, await git(dir, "rev-parse", "--git-common-dir"))).toLowerCase(); } catch { return null; }
};

/** The folders of the other projects, each repository once. */
export async function others(here) {
  const seen = new Set([null, await repoOf(here)]), out = [], mine = path.resolve(home()) + path.sep;
  for (const dir of new Set(projects().map((p) => path.resolve(p.project)))) {
    if (out.length === MOST) break;
    if (dir.startsWith(mine) || !fs.existsSync(dir)) continue;
    const id = await repoOf(dir);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(dir);
  }
  return out;
}

/** Lines for the functions and notes there that fit these words, best first. */
export async function elsewhere(here, text, n = 12) {
  const want = [...new Set(stems(text))].filter((w) => w.length > 2), code = [], notes = [];
  for (const dir of await others(here)) {
    for (const s of await C.index(dir).catch(() => [])) code.push({ ...s, file: `${dir.replace(/\\/g, "/")}/${s.file}` });
    for (const x of own(dir)) {
      if (!LEARNED.has(x.kind) || x.disputed || !stands(x, dir)) continue;
      const has = new Set(stems(`${x.text} ${x.why ?? ""}`)), fit = want.filter((w) => has.has(w)).length;
      if (fit >= Math.min(2, want.length) && fit) notes.push({ fit, line: `[learned in ${path.basename(dir)}${x.proven ? "" : ", unchecked"}] ${flat(x.text, 300)}${x.why ? ` Why: ${flat(x.why, 200)}` : ""}` });
    }
  }
  const found = C.search(code, text, n).map((s) => C.line(s) + (s.doc ? `  // ${s.doc.slice(0, 100)}` : ""));
  return [...found, ...notes.sort((a, b) => b.fit - a.fit).slice(0, 6).map((x) => x.line)];
}
