// Specialists, picked by code for each try of each job: from its files, its words and what just failed. Another failure brings another one, and when
// nothing points to a field nobody comes. It is the same worker or Checker with a specialist's eyes and a model picked for it, so it costs no turn.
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
/** The fields that fit, the best first. What just failed counts most, then the files, then the words. One word alone is chance. */
const ranked = ({ files = [], text = "", problem = "" }) => FIELDS.map((f) => ({ f, n: 2 * many(problem, f.signs) + (files.some((x) => f.files.test(x)) ? 1 : 0) + many(text, f.signs) }))
  .filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).map((x) => x.f);

/** Who should do this try, or null. `was`: who had the last one, which failed: they only come again when the failure itself is of their field. */
export function recruit({ files, text, problem = "", was = "" }) {
  return ranked({ files, text, problem }).find((f) => f.id !== was || many(problem, f.signs) >= 2) ?? null;
}
/** For the Checker, who stays one person: at most two pairs of eyes more. */
export const lookAs = (o) => { const xs = ranked(o).slice(0, 2); return xs.length ? `\n\nThis work touches ${xs.map((f) => f.id).join(" and ")}, so look with those eyes too:\n${xs.map((f) => `- ${f.eyes}`).join("\n")}` : ""; };
export const asOne = (f) => (f ? `\n\n# Work as a specialist for ${f.id}\n${f.eyes}` : "");
/** What the job hangs on, with the field added. What somebody chose for this job wins. */
export const weighAs = (weigh, f) => (!f || weigh?.focus?.length ? weigh : { smart: 3, fast: 3, cheap: 3, ...weigh, focus: f.focus });
