// What was built and learned in the user's other projects, for the Helper who looks things up. Only those MnM has worked on, and it only reads.
import fs from "node:fs";
import path from "node:path";
import * as C from "./code.mjs";
import { home } from "../basics/config.mjs";
import { bookFile, flat, own, stands } from "../memory/notes.mjs";
import { projects } from "../run/runs.mjs";
import { stems } from "../basics/words.mjs";

const MOST = 12; // projects, the latest first
const LEARNED = new Set(["decision", "deadend", "gotcha", "result", "experiment"]);

/** The folders of the other projects, each repository once. */
export function others(here) {
  const seen = new Set([bookFile(here)]), out = [], mine = path.resolve(home()) + path.sep;
  for (const dir of new Set(projects().map((p) => path.resolve(p.project)))) {
    if (out.length === MOST) break;
    if (dir.startsWith(mine) || !fs.existsSync(path.join(dir, ".git"))) continue;
    const id = bookFile(dir);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(dir);
  }
  return out;
}

/** Lines for the functions and notes there that fit these words, best first. */
export async function elsewhere(here, text, n = 12) {
  const want = [...new Set(stems(text))].filter((w) => w.length > 2), code = [], notes = [];
  for (const dir of others(here)) {
    for (const s of await C.index(dir).catch(() => [])) code.push({ ...s, file: `${dir.replace(/\\/g, "/")}/${s.file}` });
    for (const x of own(dir)) {
      if (!LEARNED.has(x.kind) || x.disputed || x.test?.check || !stands(x, dir)) continue;
      const has = new Set(stems(`${x.text} ${x.why ?? ""}`)), fit = want.filter((w) => has.has(w)).length;
      if (fit >= Math.min(2, want.length) && fit) notes.push({ fit, line: `[learned in ${path.basename(dir)}${x.proven ? "" : ", unchecked"}] ${flat(x.text, 300)}${x.why ? ` Why: ${flat(x.why, 200)}` : ""}` });
    }
  }
  const found = C.search(code, text, n).map((s) => C.line(s) + (s.doc ? `  // ${s.doc.slice(0, 100)}` : ""));
  return [...found, ...notes.sort((a, b) => b.fit - a.fit).slice(0, 6).map((x) => x.line)];
}
