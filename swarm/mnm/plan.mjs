// Small pure pieces of the workflow: names, the order of jobs, the contract everybody gets, comparing findings.
import { flat } from "./notes.mjs";

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "part";
/** A run's short name, from T3's id. Its log and its branches are named after it. */
export const runName = (id) => slug(id).slice(-12).replace(/^-/, "");
export const clip = (s, n = 300) => String(s ?? "").slice(0, n);
/** Like `clip`, but for people: it ends after a whole sentence, or else after a whole word with a sign that there is more. */
export function short(s, n = 300) {
  const t = String(s ?? "").trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n), end = [...cut.matchAll(/[.!?](?=\s)/g)].at(-1)?.index ?? -1;
  return end >= n / 4 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.search(/\s\S*$/) > 0 ? cut.search(/\s\S*$/) : n)} …`;
}
export const count = (n, what) => `${n || "no"} ${what}${n === 1 ? "" : "s"}`;

/** Sorts tasks so each comes after what it needs, and gives each a unique key. A circular need is dropped, not waited on. */
export function order(tasks) {
  const keys = new Map(), done = new Set(), out = [];
  const left = tasks.map((t) => {
    let key = slug(t.id);
    while ([...keys.values()].includes(key)) key += "-x";
    keys.set(keys.has(t.id) ? key : t.id, key);
    return { ...t, key };
  });
  while (left.length) {
    const ready = left.findIndex((t) => t.needs.every((n) => !keys.has(n) || done.has(keys.get(n))));
    const [t] = left.splice(Math.max(0, ready), 1);
    out.push({ ...t, needs: t.needs.map((n) => keys.get(n)).filter((k) => done.has(k)) });
    done.add(t.key);
  }
  return out;
}

/**
 * The plan's contract with what came in after it. Nobody reviewed an improvement, so it fills gaps but can't overrule
 * the plan. What the user said can.
 */
export function contractOf(plan, decided, refined) {
  const part = (title, xs) => (xs.length ? `\n\n${title}\n${xs.map((x) => `- ${flat(x, 600)}`).join("\n")}` : "");
  return plan.contract + part("The user decided (this wins over anything above):", decided)
    + part("Details from the council (where one contradicts the contract above, the contract wins):", refined);
}

/** "file:line problem" */
export const place = (f) => `${f.file}:${f.line} ${f.problem}`;
/** Two reviewers point at one problem when it is in the same file, a few lines apart at most. */
export const sameFinding = (a, b) => !a.missing && !b.missing && a.file === b.file && Math.abs(a.line - b.line) <= 3;
