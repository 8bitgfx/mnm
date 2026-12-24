// Sherlock: repairs keep failing, so before the next one somebody finds the cause. Code first looks for the change that broke it, by running the failing
// tests on earlier states. Then one Helper follows the evidence. A cause without a place that exists and something that was run is a guess, and is dropped.
import fs from "node:fs";
import path from "node:path";
import { EVIL, failedAt } from "./repo.mjs";
import { git } from "../basics/shell.mjs";

const STEPS = 4; // states it tries: enough for 16 changes
/** The first of `list` (oldest first) where `broken(x)` is true, when the last one is. Null when it was broken from the start or takes more steps. */
export async function firstBroken(list, broken, most = STEPS) {
  if (list.length < 2 || await broken(list[0])) return null;
  let good = 0, bad = list.length - 1;
  for (let n = 1; bad - good > 1; n++) {
    if (n >= most) return null;
    const mid = Math.floor((good + bad) / 2);
    if (await broken(list[mid])) bad = mid; else good = mid;
  }
  return list[bad];
}
/** Which merged work first made these tests of the project fail, in words, or "". Hidden tests aren't in any commit, so they say nothing here. */
export async function culprit(root, dir, base, names) {
  const own = names.filter((n) => !n.includes(EVIL)).slice(0, 5);
  if (!own.length) return "";
  const commits = (await git(dir, "rev-list", "--first-parent", "--reverse", `${base}..HEAD`)).split("\n").filter(Boolean);
  const at = await firstBroken([base, ...commits], async (c) => (await failedAt(root, c, own)).length > 0);
  if (!at) return "";
  const [subject, files] = [await git(dir, "log", "-1", "--format=%s", at), await git(dir, "diff", "--name-only", `${at}^1`, at)];
  return `Code ran ${own.join(", ")} on earlier states: they passed until ${at.slice(0, 10)} ("${subject}"), which changed ${files.split("\n").slice(0, 10).join(", ")}.`;
}
/**
 * What experiments showed besides the cause: whether what all repairs took for granted is so, and without a cause what is ruled out and what would
 * decide it next. "" when nothing was shown: a premise without an observation is a guess too. `cause`: what `solved` made of it, which says itself what is ruled out.
 */
export function learned(x, cause = "") {
  const [, is, seen = ""] = /^\W*(true|false)\b[\s,:;.-]*([^]*)$/i.exec(x?.holds ?? "") ?? [], out = [], ruled = (x?.ruledOut ?? []).filter((t) => t.trim());
  if (x?.premise?.trim() && seen.trim().length >= 12) out.push(`All tries so far took for granted: ${x.premise.trim()}\nIt is ${is.toLowerCase()}, shown by: ${seen.trim()}`);
  if (!cause && ruled.length) out.push(`Ruled out by experiment: ${ruled.join("; ")}`);
  if (!cause && out.length && x.next?.trim()) out.push(`Not found yet. What would decide it next: ${x.next.trim()}`);
  return out.join("\n");
}
/** What was found, in words for the next ruling and repair, or "" when it is only a guess. */
export function solved(x, dir) {
  if (!x?.cause?.trim() || (x.shown ?? "").trim().length < 12) return "";
  const file = String(x.where ?? "").replace(/:\d+(?:-\d+)?$/, "").trim(), full = path.resolve(dir, file);
  if (!file || !full.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(full)) return "";
  return `The cause, found by experiment: ${x.cause}\nWhere: ${x.where}\nShown by: ${x.shown}${x.ruledOut?.length ? `\nRuled out: ${x.ruledOut.join("; ")}` : ""}`;
}
