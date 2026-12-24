// What a run writes in the library, made by code out of what the run already knows. No AI is asked for any of it. Pure, except that `sources` looks up what the projects are called.
// Each returns a note for `write` in notes.mjs: one line to find it by, and a full text with the numbers.
import path from "node:path";
import { scrub } from "../basics/scrub.mjs";
import { formatLead } from "../reports/outcome.mjs";
import { clip, place, short } from "../run/plan.mjs";
import { projects } from "../run/runs.mjs";

const list = (title, xs) => (xs?.length ? `${title}\n${xs.map((x) => `- ${x}`).join("\n")}` : "");
const text = (...parts) => parts.filter(Boolean).join("\n\n");
const took = (seconds) => (seconds ? ` in ${seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`}` : "");

export const plan = ({ plan: p, goal, contract, lanes, split }) => ({
  kind: "plan", text: p.summary, why: short(goal, 280), end: "open", by: "the Lead",
  full: text(p.summary, `For: ${goal}`, ...lanes.map((l) => list(`${l.title}: ${l.goal}`, split[l.id].map((t) => `${t.title} (${t.files.join(", ")})`))), list("Promised", p.acceptance), `Contract\n${contract}`, list("Chosen", p.chose?.map(choice)), p.way && `How the team works: ${p.way}`),
});
const choice = (c) => `${c.what}, not ${c.over}: ${c.why} Wrong if: ${c.wrongIf}`;
/** Why the plan is as it is: each decision with what was passed over, and what would show that it was wrong. */
export const choices = ({ chose = [] }) => chose.slice(0, 4).map((c) => ({ kind: "decision", text: `${c.what}, not ${c.over}`, why: short(`${c.why} Wrong if: ${c.wrongIf}`, 290), by: "the Lead", full: choice(c) }));

/** Does this text lead to a folder of this computer or to another project, also when it has a link to the web as well? */
function names(text, projects) {
  const bare = text.replace(/\bhttps?:\/\/\S+/g, " "), literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return scrub(bare) !== bare || /\b(?:another|other) projects?\b/i.test(bare)
    // A plain word such as "shop" is only a project where it is written as a folder.
    || projects.some((p) => new RegExp(/[^a-z]/.test(p) && p.length > 4 ? `(?<![\\w-])${literal(p)}(?![\\w-])` : `(?<![\\w-])${literal(p)}[\\\\/]`, "i").test(bare));
}
/** What a helper found when looking for existing work. A place on this computer is somebody's private project, so it stays here. */
export const sources = (value, goal, folders = [...new Set(projects().map((p) => path.basename(p.project)))]) => (value.found ?? []).slice(0, 10).map((f) => ({
  kind: "source", text: f.what, why: short(`${f.where}. ${f.effect ?? ""}`, 290), end: undefined, by: "a helper", here: !/^https?:\/\//.test(f.where ?? "") || names(`${f.what} ${f.where} ${f.effect ?? ""}`, folders),
  full: text(f.what, `Where: ${f.where}`, f.effect, `Found for: ${short(goal, 300)}`),
}));

/** `result` as a helper gives it, with how much it weighs. */
export const endOf = ({ result, weight }) => (weight === "thin" ? "thin" : { for: "works", less: "less", against: "failed" }[result] ?? "open");
export const experiment = (test, value, about) => ({
  kind: "experiment", text: test.ask, why: short(value.found, 290), end: endOf(value), by: "a helper of the council",
  full: text(test.ask, list("Steps", test.steps), test.against && `What would speak against it: ${test.against}`, test.careful && `Careful: ${test.careful}`, `Found: ${value.found}`, `It tested this answer: ${about}`),
});

/** The cause in one line, out of what a failed check printed: the tests that fail, or its first line that says something. */
const causeOf = ({ problem = "", failing = [] }) => (failing.length ? `broke ${failing.slice(0, 3).map((t) => `"${short(t, 110)}"`).join(", ")}${failing.length > 3 ? ` and ${failing.length - 3} more` : ""}`
  : short(problem.split("\n").map((l) => l.trim()).find((l) => l && !/^#|^These are new since|^Failing because of|^In the files of this work|^> /.test(l)) ?? problem, 250));
/** A try of a job that the checks turned down, with what it changed and what broke. It stays on this computer, like finished work. */
export const rejected = ({ label, said, failed, problem, failing = [], changed = [], head }) => ({
  kind: "experiment", text: `${label}: ${causeOf({ problem, failing })}`, why: short(`Tried: ${said}`, 290), end: "failed", by: "the checks", proven: true, here: true, files: changed,
  test: { check: failed || "merge", failing: failing.slice(0, 10), commit: head }, full: text(`${label}\n\nTried: ${said}`, list("Files", changed), `Turned down by: ${failed || "the merge"}${head ? `. Commit ${head}` : ""}`, clip(problem, 6000)),
});
/** What nobody could do. */
export const deadend = ({ label, problem, failing, by, files }) => ({
  kind: "deadend", text: `${label}: ${causeOf({ problem, failing })}`, why: `tried by ${by.join(" and ")}`, files, by: "the checks", proven: true, full: `${label}\n\n${problem}`, end: "failed",
});
/**
 * One attempt to beat a score, whatever came of it: what won, what lost and what the ruler refused weigh the same for the next one.
 * idea: what was tried. ruler: { command, better }. best: the score before it, score: its own ({ valid, score, spread, samples } of measure.mjs, or null when it was
 * never measured, then `problem` says why). won: it is the best now. near: it came close.
 * fitted: it scored higher on the cases it saw and no better on the others, so it counts as failed.
 */
export const attempt = ({ idea, angle, ruler, best, score: s, won = false, near = false, fitted = false, problem = "", head, files = [] }) => {
  const at = (x) => (x?.valid ? String(Number(x.score.toPrecision(6))) : "nothing valid"), measured = !!s?.valid, spread = measured ? s.spread ?? 0 : null;
  const number = measured ? `Scored ${at(s)}, the best was ${at(best)} (${ruler.better} is better${spread ? `, spread ${Number(spread.toPrecision(3))}` : ""}).${fitted ? " Better only on the cases it could see: on the others it was no better." : ""}` : `Not counted: ${short(s?.note || problem, 220)}`;
  return {
    kind: "experiment", text: idea || angle, why: number, end: won ? "works" : near ? "less" : "failed", by: "the ruler", proven: true, files,
    test: { command: ruler.command, better: ruler.better, before: best?.valid ? best.score : null, after: measured ? s.score : null, spread, commit: head },
    full: text(idea || angle, angle && `The angle it took: ${angle}`, number, `Measured with: ${ruler.command}`, s?.samples?.length && `Every reading: ${s.samples.join(", ")}`, list("Files", files), head && `Commit ${head}`, problem && clip(problem, 4000)),
  };
};

export const work = ({ label, said, head, checks = [], changed = [], seconds, brief }) => ({
  kind: "work", text: `${label}: ${said}`, end: "works", by: "a builder", proven: true, files: changed,
  full: text(said, `Asked for\n${clip(brief, 4000)}`, list("Files", changed), `Passed ${checks.map((c) => c.name).join(", ") || "no checks"}${took(seconds)}. Commit ${head}.`),
});

/** A mistake that a review found, still there. Its end changes once whoever found it says that it is gone. */
export const mistake = (f, who) => ({ kind: "mistake", text: place(f), why: short(f.proof, 290), end: "open", files: [f.file], by: `the ${who}`, full: text(place(f), `Proof: ${f.proof}`) });

/** How a build ended. */
export const result = ({ how, goal, out, end }) => ({
  end, full: text(how, `Goal: ${goal}`, list("Checks", out.checks), list("Unfinished", out.unfinished), list("Open problems", out.openFindings), list("Not proven", out.unproven), list("Notes", out.notes), `Branch ${out.branch}. ${out.size}`),
});

/** Each claim of an answer that somebody put to the test: what holds and what doesn't is worth more to the next one than the answer. */
export const findings = ({ goal, claims }) => claims.filter((c) => ["checked", "wrong"].includes(c.state) || c.check).slice(0, 12).map((c) => ({
  kind: "finding", text: c.text, why: short(c.how, 290), end: { wrong: "failed", checked: "works" }[c.state] ?? "thin", by: c.state === "unsure" ? "the council" : "the council, tested by another AI", ...(c.check && { test: { command: c.check } }),
  full: text(c.text, `${c.mark}: ${c.how}`, c.but && `But: ${c.but}`, c.check && `Test it again: ${c.check}`, `Found while answering: ${short(goal, 400)}`),
}));

/** The council's answer, with every claim, how it was tested and what was not chosen. */
export const answer = ({ goal, answer: a, unproven, ok, sure }) => ({
  end: sure ? "works" : ok ? "thin" : "failed",
  full: text(`Question: ${goal}`, a.decision, a.why, a.askedStatus && `Outcome status: ${a.askedStatus}`, a.bestLead && `Promising lead (${a.bestLead.strength}): ${formatLead(a.bestLead)}`,
    list("What it stands on", a.claims.map((c) => `[${c.mark}] ${c.text} (${c.how})`)), list("Not chosen", a.rejected.map((r) => `${r.option}: ${r.why}`)),
    list("Nobody could show", a.unsure), list("Not confirmed", unproven), list("Next", a.next)),
});
