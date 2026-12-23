// Who has read what: for each AI its role, what was in its brief, what was suggested to it and what it opened.
// So nobody is told the same thing twice, and what nobody opens is suggested less often.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { jsonLines, readText } from "../basics/files.mjs";
import { bookFile } from "./notes.mjs";

const file = (root) => path.join(path.dirname(bookFile(root)), "reading.jsonl");
const MOST = 2e6, KEEP = 4000; // bytes, and the lines that stay when it gets longer than that

function add(root, row) {
  const at = file(root);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  if ((fs.statSync(at, { throwIfNoEntry: false })?.size ?? 0) > MOST) fs.writeFileSync(at, readText(at).split("\n").slice(-KEEP).join("\n"));
  fs.appendFileSync(at, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n");
}

/** What an AI calls itself in a helper command. It says nothing about its role: that is looked up, so nobody can ask for more by another name. */
export const keyOf = (run, name) => crypto.createHash("sha256").update(`${run} ${name}`).digest("hex").slice(0, 6);

/** Code says who starts work, what it may see (`as`, see maySee in notes.mjs) and what it has in its brief. */
export const begins = (root, { run, me, who, as, had = [] }) => add(root, { op: "reader", run, me, who, as, had });
/** They were told all of it, so there is nothing left to open. */
export const told = (root, { run, me, thread }, ids) => ids.length && add(root, { op: "told", run, me, thread, ids });
/** `thread`: one AI can take over from another under the same name, and hasn't read what that one read. */
export const suggested = (root, { run, me, thread }, ids, shelf = false) => ids.length && add(root, { op: "suggested", run, me, thread, ids, ...(shelf && { shelf }) });
export const opened = (root, { run, me, thread }, id) => add(root, { op: "opened", run, me, thread, ids: [id] });

/**
 * { as, who, seen, ignored, left, opens }. `seen`: what this reader had, was pointed to or opened. `ignored`: for each id how often
 * somebody left it closed since it was last opened. `left`: how many this reader left closed. `opens`: how often each was opened.
 * `as` is undefined for somebody nobody announced.
 */
export function reading(root, { run, me, thread } = {}) {
  const rows = jsonLines(readText(file(root))), seen = new Set(), ignored = new Map(), opens = new Map();
  const shelved = new Set();
  let as, who, left = 0;
  for (const r of rows) {
    const mine = !!me && r.run === run && r.me === me, same = mine && (r.thread ?? null) === (thread ?? null);
    if (r.op === "reader" && mine) { as = r.as; who = r.who; for (const id of r.had) seen.add(id); }
    for (const id of r.ids ?? []) {
      if (same) seen.add(id);
      if (r.op === "told") continue;
      if (same) { left = r.op === "opened" ? 0 : left + 1; }
      if (r.op === "opened") { ignored.delete(id); opens.set(id, (opens.get(id) ?? 0) + 1); } else if (r.op === "suggested") {
        // Everybody in a run gets much the same shelf, so that counts once for each run.
        if (r.shelf) { if (shelved.has(`${r.run} ${id}`)) continue; shelved.add(`${r.run} ${id}`); }
        ignored.set(id, (ignored.get(id) ?? 0) + 1);
      }
    }
  }
  return { as, who, seen, ignored, left, opens };
}
