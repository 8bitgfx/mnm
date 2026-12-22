// What a run writes in the library, made by code out of what the run already knows. No AI is asked for any of it. Pure.
// Each returns a note for `write` in notes.mjs: one line to find it by, and a full text with the numbers.
import { formatLead } from "./outcome.mjs";
import { clip, place, short } from "./plan.mjs";

const list = (title, xs) => (xs?.length ? `${title}\n${xs.map((x) => `- ${x}`).join("\n")}` : "");
const text = (...parts) => parts.filter(Boolean).join("\n\n");
const took = (seconds) => (seconds ? ` in ${seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`}` : "");

export const plan = ({ plan: p, goal, contract, lanes, split }) => ({
  kind: "plan", text: p.summary, why: short(goal, 280), end: "open", by: "the Lead",
  full: text(p.summary, `For: ${goal}`, ...lanes.map((l) => list(`${l.title}: ${l.goal}`, split[l.id].map((t) => `${t.title} (${t.files.join(", ")})`))), list("Promised", p.acceptance), `Contract\n${contract}`, p.way && `How the team works: ${p.way}`),
});

/** What a helper found when looking for existing work. A place on this computer is somebody's private project, so it stays here. */
export const sources = (value, goal) => (value.found ?? []).slice(0, 10).map((f) => ({
  kind: "source", text: f.what, why: short(`${f.where}. ${f.effect ?? ""}`, 290), end: undefined, by: "a helper", here: !/^https?:\/\//.test(f.where ?? ""),
  full: text(f.what, `Where: ${f.where}`, f.effect, `Found for: ${short(goal, 300)}`),
}));

/** `result` as a helper gives it, with how much it weighs. */
export const endOf = ({ result, weight }) => (weight === "thin" ? "thin" : { for: "works", less: "less", against: "failed" }[result] ?? "open");
export const experiment = (test, value, about) => ({
  kind: "experiment", text: test.ask, why: short(value.found, 290), end: endOf(value), by: "a helper of the council",
  full: text(test.ask, list("Steps", test.steps), test.against && `What would speak against it: ${test.against}`, test.careful && `Careful: ${test.careful}`, `Found: ${value.found}`, `It tested this answer: ${about}`),
});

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
export const findings = ({ goal, claims }) => claims.filter((c) => ["checked", "wrong"].includes(c.state)).slice(0, 12).map((c) => ({
  kind: "finding", text: c.text, why: short(c.how, 290), end: c.state === "wrong" ? "failed" : "works", by: "the council, tested by another AI",
  full: text(c.text, `${c.mark}: ${c.how}`, c.but && `But: ${c.but}`, `Found while answering: ${short(goal, 400)}`),
}));

/** The council's answer, with every claim, how it was tested and what was not chosen. */
export const answer = ({ goal, answer: a, unproven, ok, sure }) => ({
  end: sure ? "works" : ok ? "thin" : "failed",
  full: text(`Question: ${goal}`, a.decision, a.why, a.askedStatus && `Outcome status: ${a.askedStatus}`, a.bestLead && `Promising lead (${a.bestLead.strength}): ${formatLead(a.bestLead)}`,
    list("What it stands on", a.claims.map((c) => `[${c.mark}] ${c.text} (${c.how})`)), list("Not chosen", a.rejected.map((r) => `${r.option}: ${r.why}`)),
    list("Nobody could show", a.unsure), list("Not confirmed", unproven), list("Next", a.next)),
});
