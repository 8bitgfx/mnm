// Specialists: those the Dispatcher, the Lead or a mod that joined the run (mods/join.mjs) named for this job, and otherwise picked by code for each try of each job: from its files, its words and what just failed. Another failure brings another one, and when
// nothing points to a field nobody comes. It is the same worker or Checker with a specialist's eyes and a model picked for it, so it costs no turn.
import { flat } from "../memory/notes.mjs";
import { phrase, rootOf } from "../basics/words.mjs";
import { METHODS } from "./patterns.mjs";

/** files: paths that belong to the field. signs: words that do. eyes: what somebody from the field looks at that others forget. focus: see FOCUS. */
const FIELDS = [
  { id: "concurrency", files: /queue|lock|worker|mutex|scheduler/i, signs: /\b(?:race condition|deadlock|concurren\w+|mutex|locks?|lease|parallel (?:writes?|requests?)|atomic\w*|two (?:calls|writers|processes) at once)\b/gi, focus: ["reasoning"], eyes: "Which two steps can happen in the other order, or at the same time? Hold no lock while waiting. What happens when one dies halfway?" },
  { id: "security", files: /auth|login|session|crypto|permission|token/i, signs: /\b(?:auth\w*|passwords?|permissions?|injection|xss|csrf|secrets?|encrypt\w*|sanitiz\w*|untrusted|access control|oauth|jwt)\b/gi, focus: ["reasoning"], eyes: "What does an attacker control? Check on the server, refuse by default, compare secrets in constant time, and let nothing secret into logs or errors." },
  { id: "database", files: /\.sql$|migrat|schema\.(?:prisma|rb)|models?\.py$/i, signs: /\b(?:sql\w*|postgres\w*|database|migrations?|transactions?|foreign key|n\+1|queries|index(?:es)? on)\b/gi, focus: ["coding"], eyes: "What does it do to rows that exist already, and can it be undone? One transaction for what belongs together, an index for what is searched, no query inside a loop." },
  { id: "performance", files: /bench|perf/i, signs: /\b(?:slow\w*|latency|throughput|performance|profil\w+|faster|speed ?up|out of memory|memory leak|timed? ?out)\b/gi, focus: ["coding"], eyes: "Measure first where the time goes, and change only that. Look for the same work done twice, and for what grows faster than its input." },
  { id: "numerics", files: /solver|optimi[sz]|numeric|simulat|train/i, signs: /\b(?:solver|heuristic|objective|float\w*|rounding|precision|gradient|convergence|integer program\w*|simulation|statistic\w*|tolerance)\b/gi, focus: ["reasoning"], eyes: "Check a result from scratch, apart from what produced it. Mind rounding, units and seeds, and never compare two noisy results by one run each." },
  { id: "interface", files: /\.(?:css|scss|html|vue|svelte|[jt]sx)$/i, signs: /\b(?:ui|css|layout|responsive|buttons?|accessib\w+|keyboard|screen reader|dark mode|hover|modal)\b/gi, focus: ["coding"], eyes: "Try it empty, very long, loading and failed, by keyboard, and on a narrow screen. Use the parts and colours the project has." },
  { id: "parsing", files: /pars|lexer|token|grammar|csv|format/i, signs: /\b(?:pars(?:e|er|ing)|regex\w*|grammar|unicode|encoding|escap(?:e|ing)|malformed|csv|yaml|serializ\w+)\b/gi, focus: ["coding"], eyes: "Empty, cut off, nested, quoted, unicode, and both line endings. Say where bad input is wrong instead of guessing." },
  { id: "platform", files: /\.(?:sh|ps1|bat)$|dockerfile|\.github\/|installer/i, signs: /\b(?:windows|macos|linux|docker\w*|enoent|eperm|eacces|ebusy|line endings|crlf|path separators?|ci (?:fails|runner)|install(?:er|s)?)\b/gi, focus: ["agentic"], eyes: "Paths with spaces, a file in use, other line endings, a program that isn't installed, and a second run after one that broke off." },
];

const many = (text, r) => new Set(String(text ?? "").match(r)?.map((w) => w.toLowerCase())).size;
/** What the Dispatcher says a job calls for, as far as code can use it: { experts, methods, risks, uses }. `have`: the names of what is here. `packs`: the mods that joined: up to 3 of their experts come on top of the Dispatcher's,
 * who all stay. Of one field there is one, with the eyes of both. The rest is dropped. */
export function called(v, have = [], packs = []) {
  const say = (xs, n) => [...new Set((xs ?? []).map((x) => flat(x, n)).filter((x) => x && !/^(?:none|n\/a|-)\.?$/i.test(x)))].slice(0, 3), low = (s) => String(s).trim().toLowerCase();
  const experts = (v?.experts ?? []).map((e) => ({ field: flat(e.field, 60), eyes: flat(e.eyes, 240) })).filter((e, i, all) => e.field && all.findIndex((x) => low(x.field) === low(e.field)) === i).slice(0, 3);
  // The first of each pack, then the second of each, so that a strong one doesn't push the others out.
  const theirs = [0, 1, 2].flatMap((i) => (packs ?? []).flatMap((p) => (p.experts[i] ? [{ ...p.experts[i], from: p.id }] : [])));
  let room = 3;
  for (const e of theirs) {
    const same = experts.find((x) => low(x.field) === low(e.field));
    if (same) { if (!same.eyes.includes(e.eyes)) Object.assign(same, { eyes: `${same.eyes} ${e.eyes}`.trim(), from: e.from }); }
    else if (room-- > 0) experts.push(e);
  }
  return { experts, methods: say(v?.methods, 40).map(low).filter((m) => METHODS.includes(m)), risks: say(v?.risks, 200), uses: have.filter((h) => (v?.uses ?? []).some((u) => low(u) === low(h))).slice(0, 5) };
}
/** Words of a field's name that every field has. */
const ANY = new Set("programming design engineering development system software web data test testing code computer science expert analysis language application app tool user".split(" ").map(rootOf));
/** How much a text is about an expert's field: 2 for each word of its name, and 2 when it has three words of what they look at. */
const about = (f, text) => {
  if (!f.field || !text) return 0;
  const has = new Set(phrase(text)), hits = (s) => new Set(phrase(s).filter((w) => !w.includes("+") && !ANY.has(w) && has.has(w))).size;
  return 2 * hits(f.field) + (hits(f.eyes) >= 3 ? 2 : 0);
};
const asField = (e) => ({ id: e.field, field: e.field, eyes: e.eyes });
/** Whom the Lead named for a task: one of the experts, a field from above, or somebody new ("field: what they check"). */
function byName(name, experts) {
  const n = flat(name, 300), [field, ...eyes] = n.split(":"), same = (x) => x.toLowerCase() === field.trim().toLowerCase();
  return !field.trim() ? null : experts.find((e) => same(e.id)) ?? FIELDS.find((f) => same(f.id)) ?? asField({ field: flat(field, 60), eyes: eyes.join(":").trim() });
}
/** The fields that fit, the best first. What just failed counts most, then the files, then the words. One word alone is chance. */
const scored = ({ files = [], text = "", problem = "" }) => FIELDS.map((f) => ({ f, n: 2 * many(problem, f.signs) + (files.some((x) => f.files.test(x)) ? 1 : 0) + many(text, f.signs) }))
  .filter((x) => x.n >= 2).sort((a, b) => b.n - a.n);

/**
 * Who should do this try, or null. `named`: whom the Lead wants for the first one. `experts`: whom the Dispatcher named for the whole job. Before anything failed those go first; after
 * that what failed decides. `was`: who had the last try, which failed: they only come again when the failure itself is of their field.
 */
export function recruit({ files = [], text = "", problem = "", was = "", experts = [], named = "" }) {
  const own = experts.map(asField), lead = byName(named, own), first = (f) => (problem || !f.field ? 0 : 1);
  if (lead && !problem) return lead;
  const told = `${text} ${files.join(" ")}`, theirs = own.map((f) => ({ f, n: 2 * about(f, problem) + about(f, told) })).filter((x) => x.n >= 2);
  return [...theirs, ...scored({ files, text, problem })].sort((a, b) => first(b.f) - first(a.f) || b.n - a.n).find(({ f }) => f.id !== was || (f.field ? about(f, problem) : many(problem, f.signs)) >= 2)?.f ?? null;
}
/** For the Checker, who stays one person: the eyes of the Dispatcher's experts, or else of two fields that fit, and what would hurt most. */
export const lookAs = ({ experts = [], risks = [], ...o }) => {
  const xs = [...experts.map(asField), ...scored(o).map((x) => x.f).slice(0, Math.max(0, 2 - experts.length))];
  return (xs.length ? `\n\nThis work touches ${xs.map((f) => f.id).join(" and ")}, so look with those eyes too:\n${xs.map((f) => `- ${f.eyes || f.id}`).join("\n")}` : "")
    + (risks.length ? `\n\nWorst if wrong here, so go for these first, each with the method that would show it (a rule over many inputs, an order of steps, a break halfway, a second way to the same result):\n${risks.map((r) => `- ${r}`).join("\n")}` : "");
};
export const asOne = (f) => (f ? `\n\n# Work as a specialist for ${f.id}${f.eyes ? `\n${f.eyes}` : ""}` : "");
/** What the job hangs on, with the field added. What somebody chose for this job wins. */
export const weighAs = (weigh, f) => (!f?.focus || weigh?.focus?.length ? weigh : { smart: 3, fast: 3, cheap: 3, ...weigh, focus: f.focus });
