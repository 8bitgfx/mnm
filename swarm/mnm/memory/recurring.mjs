// Mistakes that came back in another run although they were written down. Another note won't stop them, so whoever plans a build is asked to make them impossible.
import { isTest } from "../checks/gates.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { short } from "../run/plan.mjs";
import { runFile } from "../run/runs.mjs";
import { alike, bare, clash, KINDS, own, sameThing, stands, words } from "./notes.mjs";

const MOST = 3;
const MISTAKES = new Set(["mistake", "gotcha", "deadend"]);
/** Says something about the run, the quota or the computer, and nothing about the code. */
const NOT_THE_CODE = /\b(?:quota|rate limit|ran out of|out of time|timed out|took too long|stopped after \d+ ?s|under load|busy computer|flaky)\b/i;
const byChecks = (n) => n.by === "the checks";

/** What went wrong, without who did it: { place, tests, text }. */
function cause(n) {
  const at = n.kind === "mistake" ? /^(\S+:\d+) (.*)$/s.exec(n.text) : null, text = bare(at?.[2] ?? (byChecks(n) ? n.text.replace(/^[^:]*: /, "") : n.text));
  return { place: at && !at[1].endsWith(":0") ? at[1] : "", tests: n.test?.failing ?? [], text };
}
/** The same mistake: the same line of the same file, or the same thing in other words. */
const again = (a, b) => (!!a.place && a.place === b.place) || (!a.tests.length && !b.tests.length && sameThing(a.text, b.text));

/** Tests that failed among others and passed alone, as the logs of these runs have it. */
const shaky = (runs) => new Set(runs.flatMap((r) => jsonLines(readText(runFile(r))).filter((e) => e.type === "gate").flatMap((e) => (e.results ?? []).flatMap((x) => x.flaky ?? []))));

/**
 * Is there something by now that keeps it from coming back? The simplest rule that code can check: something later than the last time names it, and that is a decision,
 * a way to do things here, or work or a try that passed. Work also counts when it changed the same file together with a test: builders say what they fixed, not where.
 */
function guarded(g, notes) {
  return notes.some((n) => {
    if (n.at <= g.last || g.ids.has(n.id) || !(["decision", "skill"].includes(n.kind) || n.end === "works") || n.kind === "mistake") return false;
    if (n.kind === "work" && g.file && n.files.includes(g.file) && n.files.some((f) => f !== g.file && isTest(f))) return true;
    const said = `${n.text} ${n.why ?? ""}`;
    return g.test ? said.includes(g.test) || alike(words(g.test), words(said)) : g.causes.some((c) => sameThing(c.text, n.text));
  });
}

/** Every time something went wrong, one row for each run: { n, run, at }. A note that was seen again is one with more runs. */
const times = (n) => n.says.filter((s) => s.id).map((s) => ({ n, run: s.run, at: s.at }));
const group = (key, rows, more) => {
  const at = rows.map((r) => r.at).sort(), notes = [...new Set(rows.map((r) => r.n))].sort((a, b) => (a.at < b.at ? -1 : 1));
  return { key, runs: new Set(rows.map((r) => r.run)).size, times: rows.length, last: at.at(-1), notes, ids: new Set(notes.map((n) => n.id)), causes: notes.map(cause), ...more };
};

/** For the Lead who plans a build: what came back in at least two runs and nothing stops yet, at most three, the most runs first. "" when there is nothing. */
export function recurring(root) {
  const notes = own(root).filter((n) => stands(n, root)), wrong = notes.filter((n) => !n.disputed && !n.contra
    && (MISTAKES.has(n.kind) || (n.kind === "experiment" && n.test?.check)) // of the tries only those that the checks turned down
    && !(byChecks(n) && NOT_THE_CODE.test(`${n.text} ${n.why ?? ""}`)) && (n.end !== "works" || n.kind === "mistake")); // a mistake that "works" was repaired, and came back all the same
  const byTest = new Map(), like = [];
  for (const n of wrong) {
    const c = cause(n);
    if (n.test?.check && c.tests.length) { for (const t of c.tests) byTest.set(t, [...(byTest.get(t) ?? []), ...times(n)]); continue; }
    if (!c.text || (byChecks(n) && /^(?:broke "|#+ )/.test(n.text.replace(/^[^:]*: /, "")))) continue; // a dead end over a test: the tries before it say which one
    const g = like.find((x) => x.some((o) => again(o.c, c)));
    if (g) g.push({ n, c }); else like.push([{ n, c }]);
  }
  const twice = (g) => g.runs > 1;
  const tests = [...byTest].map(([t, rows]) => group(t, rows, { test: t })).filter(twice), odd = tests.length ? shaky([...new Set(notes.flatMap((n) => n.runs))].filter(Boolean)) : new Set();
  const others = like.map((g) => group(g[0].n.id, g.flatMap((x) => times(x.n)), { file: g.at(-1).n.kind === "mistake" ? g.at(-1).n.files[0] : "" })).filter(twice);
  const seen = new Set(), back = [...others, ...tests.filter((g) => !odd.has(g.test))].filter((g) => !guarded(g, notes)).sort((a, b) => b.runs - a.runs || b.times - a.times || (a.last < b.last ? 1 : -1))
    .filter((g) => { const k = [...g.ids].join(); return !seen.has(k) && seen.add(k); }).slice(0, MOST); // tests that always broke together are one mistake
  if (!back.length) return "";
  const line = (g) => {
    const n = g.notes.at(-1), odds = g.notes.some((a) => g.notes.some((b) => clash(a, b))) ? " (these notes contradict each other: settle first which one holds)" : "", what = g.test ? `the test "${short(g.test, 140)}" broke again. Latest: ${short(n.why || n.text, 160)}` : short(n.text, 300);
    return `- [came back in ${g.runs} runs, ${g.times} times, ${g.test ? "broken by the work" : KINDS[n.kind]}, ${g.notes.slice(-3).map((x) => x.id).join(", ")}] ${what}${odds}`;
  };
  return `\n\n# Mistakes that keep coming back here, although they were written down\n${back.map(line).join("\n")}\nIf this work touches it, make it impossible: a type, a lint rule, a test or a script, not another note. Take the simplest one that code can check, and say in the plan which.`;
}
