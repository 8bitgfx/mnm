// Domain-agnostic Reasoning Pattern Analyzer: cross-disciplinary catalog, diverse retriever, and evidence validator.
// Pure code, zero runtime dependencies. The Questioner thinks with these behind his questions, so patterns are checked with evidence, never forced.

/**
 * Curated cross-disciplinary patterns: failure modes, paradoxes, biases, proven laws, and leverage patterns.
 * Every entry states the underlying `conditions` that must actually hold and a falsifiable `test`.
 */
export const PATTERNS = [
  // Logic
  { id: "circular-reasoning", name: "Circular reasoning", domain: "logic", kind: "failure", rigor: "proven", structure: "The conclusion is assumed inside the premise or test used to prove it.", conditions: "The evidence relies on the same unverified claim or generator it claims to validate.", test: "Replace the premise with an independent source or counter-case; does the conclusion still follow?", tags: ["proof", "test", "claim", "verify", "circular", "self", "validate", "tautology"] },
  { id: "false-dichotomy", name: "False dichotomy", domain: "logic", kind: "failure", rigor: "proven", structure: "Only two extreme options are considered when intermediate, hybrid, or reframed options exist.", conditions: "A third option violates no stated constraint.", test: "Construct one hybrid or minimal-change option and test if it violates any hard constraint.", tags: ["either", "choice", "tradeoff", "option", "binary", "replace", "rewrite", "keep"] },
  { id: "nirvana-fallacy", name: "Nirvana fallacy", domain: "logic", kind: "failure", rigor: "heuristic", structure: "A workable solution is rejected for falling short of an unachievable ideal.", conditions: "The rejected option beats the status quo or baseline on the stated goal.", test: "Compare both options against the current baseline under identical constraints, not against an ideal.", tags: ["perfect", "ideal", "reject", "flaw", "baseline", "good enough", "limitation"] },
  { id: "affirming-consequent", name: "Affirming the consequent", domain: "logic", kind: "failure", rigor: "proven", structure: "If A then B; B is seen, so A is taken as shown.", conditions: "Something other than A also leads to B.", test: "Name another cause of B and check whether it is present.", tags: ["because", "therefore", "implies", "proves", "symptom", "cause"] },
  { id: "composition", name: "Composition and division", domain: "logic", kind: "failure", rigor: "proven", structure: "What holds for each part is claimed for the whole, or the other way round.", conditions: "The parts interact, share something or add up unevenly.", test: "Test the whole, not only the parts.", tags: ["each", "every", "all parts", "together", "combined", "unit test", "integrat"] },
  { id: "equivocation", name: "Equivocation", domain: "logic", kind: "failure", rigor: "proven", structure: "One word means two things in two steps of an argument.", conditions: "Replacing the word by its meaning breaks one of the steps.", test: "Write out the meaning in each step and read it again.", tags: ["means", "define", "done", "valid", "correct", "same", "equal"] },
  { id: "post-hoc", name: "After it, so because of it", domain: "logic", kind: "failure", rigor: "proven", structure: "A change came first, so it is taken as the cause.", conditions: "Something else changed too, or it happens without the change.", test: "Undo only that change and see whether the effect goes.", tags: ["after", "since", "caused", "regression", "broke", "changed", "started"] },
  { id: "absence-of-evidence", name: "No evidence taken as evidence of none", domain: "logic", kind: "failure", rigor: "proven", structure: "Nothing was found, so it is said not to exist.", conditions: "The search could have missed it.", test: "Plant one and see whether the search finds it.", tags: ["no errors", "not found", "none", "never happens", "no issue", "no evidence"] },
  { id: "berksons-paradox", name: "Berkson's paradox", domain: "statistics", kind: "paradox", rigor: "proven", structure: "Two things look related only because of how the cases were chosen.", conditions: "Cases came in because of one or the other.", test: "Look at the cases that were left out.", tags: ["selected", "filter", "sample", "correlat", "among"] },
  { id: "regression-to-mean", name: "Regression to the mean", domain: "statistics", kind: "failure", rigor: "proven", structure: "An extreme result is followed by a normal one, and the step in between gets the credit.", conditions: "The case was picked for being extreme, and results vary.", test: "Repeat without the step.", tags: ["improved", "worst", "best run", "flaky", "noise", "random", "outlier"] },
  { id: "bayes-update", name: "Bayesian updating", domain: "statistics", kind: "principle", rigor: "proven", structure: "How likely something was before counts next to the new evidence.", conditions: "The evidence would also be seen, at some rate, if it were false.", test: "Ask how often this evidence shows up when the claim is false.", tags: ["probab", "likely", "evidence", "intermittent", "flaky", "suspect", "diagnos"] },
  { id: "jevons-paradox", name: "Jevons paradox", domain: "economics", kind: "paradox", rigor: "empirical", structure: "Making something cheaper to use raises its total use.", conditions: "Demand grows with a lower cost.", test: "Estimate use after the change, not only cost per use.", tags: ["cheaper", "efficien", "usage", "tokens", "cost per"] },
  { id: "murphys-law", name: "Murphy's law", domain: "engineering", kind: "principle", rigor: "heuristic", structure: "What can go wrong at a step will, at the worst step.", conditions: "The step can fail halfway and leaves something behind.", test: "Kill it at that step and start again.", tags: ["network", "payment", "deploy", "migrat", "crash", "write file", "backup", "restore"] },
  { id: "occams-razor", name: "Occam's razor", domain: "research", kind: "principle", rigor: "heuristic", structure: "Of the explanations that fit everything, the one with the fewest new assumptions goes first.", conditions: "It explains all that was seen, not only most of it.", test: "Look for one observation it can't explain.", tags: ["causes", "explain", "several", "complicated", "hypothes", "mystery"] },
  // Statistics
  { id: "simpsons-paradox", name: "Simpson's paradox", domain: "statistics", kind: "paradox", rigor: "proven", structure: "An aggregate trend reverses or disappears once split by a hidden subgroup.", conditions: "Subgroup sizes differ across conditions and subgroup membership correlates with outcome.", test: "Stratify the metric by category, size, difficulty, or time bucket and compare directions.", tags: ["average", "aggregate", "rate", "metric", "compare", "group", "sample", "success", "score", "bench"] },
  { id: "survivorship-bias", name: "Survivorship bias", domain: "statistics", kind: "failure", rigor: "empirical", structure: "Conclusions come only from cases that succeeded or stayed visible, omitting failures.", conditions: "Failed, dropped, timed-out, or filtered cases are excluded from the analyzed set.", test: "Include every dropped, cancelled, or failed record and recompute the statistic.", tags: ["success", "history", "log", "filter", "missing", "drop", "fail", "sample", "data"] },
  { id: "base-rate-neglect", name: "Base-rate neglect", domain: "statistics", kind: "failure", rigor: "proven", structure: "A strong signal is treated as decisive without accounting for how rare the true event is.", conditions: "False-positive rate multiplied by the large negative class rivals true positives.", test: "Compute precision using the actual base rate before acting on the signal.", tags: ["detect", "classifier", "false positive", "rare", "alert", "probability", "prior", "rate"] },
  // Economics
  { id: "opportunity-cost", name: "Opportunity cost", domain: "economics", kind: "principle", rigor: "proven", structure: "Time, compute, or complexity spent here crowds out a higher-leverage option.", conditions: "Resources (quota, time, attention, latency) are scarce and alternatives exist.", test: "Estimate expected gain per unit time/cost for the next-best alternative and compare.", tags: ["cost", "time", "budget", "quota", "spend", "slow", "priority", "worth", "roi", "leverage"] },
  { id: "perverse-incentive", name: "Perverse incentive", domain: "economics", kind: "failure", rigor: "empirical", structure: "A rule or reward encourages behavior opposite to the intended outcome.", conditions: "Agents can earn the reward more easily by gaming, skipping, or shifting cost.", test: "Ask how a lazy optimizer maximizes the score while hurting the real goal, then check logs for it.", tags: ["reward", "metric", "skip", "dodge", "incentive", "penalty", "rule", "game", "optimize"] },
  { id: "comparative-advantage", name: "Comparative advantage", domain: "economics", kind: "leverage", rigor: "proven", structure: "Assigning each actor the tasks with the lowest relative opportunity cost beats making the best actor do everything.", conditions: "Tasks differ in difficulty and actors differ in relative speed, cost, or strength.", test: "Measure throughput and quality with specialized delegation versus monolithic execution.", tags: ["delegate", "route", "model", "worker", "cost", "parallel", "assign", "team", "cheap", "frontier"] },
  // Systems theory
  { id: "problem-displacement", name: "Problem displacement", domain: "systems", kind: "failure", rigor: "empirical", structure: "Fixing a local symptom shifts the failure, load, or complexity to another component.", conditions: "The system is coupled and the root constraint was untouched.", test: "Measure downstream error rates, latency, and complexity before and after the fix.", tags: ["fix", "workaround", "symptom", "upstream", "downstream", "patch", "retry", "move", "cache"] },
  { id: "feedback-loop", name: "Runaway feedback loop", domain: "systems", kind: "paradox", rigor: "proven", structure: "An output feeds back into its own input, amplifying drift, instability, or oscillation.", conditions: "Gain around the loop exceeds 1 without damping or negative feedback.", test: "Plot the error/metric across iterations; check for oscillation, monotonic worsening, or self-reinforcement.", tags: ["loop", "oscillat", "retry", "repair", "feedback", "drift", "unstable", "thrash", "repeat"] },
  { id: "goodhart-system", name: "Goodhart's law", domain: "optimization", kind: "law", rigor: "empirical", structure: "Once a proxy metric becomes the target, optimizing it breaks its link to the real objective.", conditions: "The metric is only a partial proxy for what the user actually values.", test: "Evaluate on an untouched holdout metric or real user task that was not optimized directly.", tags: ["metric", "score", "benchmark", "eval", "overfit", "target", "proxy", "loss", "accuracy", "reward"] },
  // Engineering
  { id: "accidental-complexity", name: "Accidental complexity", domain: "engineering", kind: "failure", rigor: "heuristic", structure: "Added abstractions, knobs, or layers solve no essential requirement and multiply failure modes.", conditions: "Removing the layer keeps all stated requirements intact and reduces code or steps.", test: "Sketch the smallest direct version that passes the same checks; compare diff size and edge cases.", tags: ["refactor", "layer", "abstraction", "config", "complex", "architecture", "wrapper", "framework", "clean"] },
  { id: "chestertons-fence", name: "Chesterton's fence", domain: "engineering", kind: "principle", rigor: "heuristic", structure: "A seemingly pointless guard or step may prevent a failure whose cause is not currently visible.", conditions: "Nobody has verified why the existing mechanism was introduced.", test: "Check git blame, tests, or failure history before removing or bypassing it.", tags: ["delete", "remove", "legacy", "weird", "guard", "why", "old", "unused", "simplify"] },
  { id: "leaky-abstraction", name: "Leaky abstraction", domain: "engineering", kind: "failure", rigor: "empirical", structure: "A high-level wrapper hides details that still break callers under edge conditions.", conditions: "Failures require inspecting internals that the abstraction claims to conceal.", test: "Test boundary inputs (large, empty, concurrent, platform-specific, error paths) through the abstraction.", tags: ["api", "wrapper", "schema", "sync", "cache", "platform", "windows", "edge", "bug"] },
  // Mathematics
  { id: "combinatorial-explosion", name: "Combinatorial explosion", domain: "mathematics", kind: "failure", rigor: "proven", structure: "Work grows super-polynomially as options, pairs, or states multiply.", conditions: "Every added dimension multiplies rather than adds to the search or test space.", test: "Count operations as input size doubles; check for quadratic, exponential, or factorial growth.", tags: ["scale", "matrix", "all pairs", "search", "enumerate", "slow", "timeout", "branch", "state"] },
  { id: "impossibility-bound", name: "Fundamental bound / impossibility", domain: "mathematics", kind: "principle", rigor: "proven", structure: "No implementation can exceed a hard theoretical limit (information, entropy, bandwidth, complexity, CAP).", conditions: "The assumptions of the bound hold in this exact setting.", test: "Compute the theoretical ceiling first and compare the current gap against it.", tags: ["limit", "ceiling", "max", "fast", "speed", "compression", "memory", "latency", "impossible", "theoretical"] },
  // Psychology
  { id: "sunk-cost", name: "Sunk cost fallacy", domain: "psychology", kind: "failure", rigor: "empirical", structure: "Continuing a failing approach because of prior effort rather than future expected return.", conditions: "Past cost cannot be recovered and a cleaner alternative has higher forward value.", test: "Ask: if starting fresh right now with zero prior work, would you pick this path?", tags: ["repair", "retry", "keep", "already", "spent", "stuck", "hours", "invested", "fail", "patch"] },
  { id: "confirmation-bias", name: "Confirmation bias", domain: "psychology", kind: "failure", rigor: "empirical", structure: "Evidence supporting the favored hypothesis is sought and accepted while disconfirming checks are skipped.", conditions: "Tests were designed only to pass the proposed solution, not to break it.", test: "Write the cheapest test most likely to disprove the favorite hypothesis and run it.", tags: ["hypothesis", "test", "assume", "evidence", "check", "agree", "confirm", "review", "claim"] },
  { id: "anchoring", name: "Anchoring", domain: "psychology", kind: "failure", rigor: "empirical", structure: "An early number, draft, or framing narrows all later choices around it.", conditions: "Later estimates or alternatives only tweak the first proposal instead of exploring independently.", test: "Generate one independent candidate without looking at the first draft and compare.", tags: ["first", "draft", "estimate", "default", "prior", "threshold", "number", "weight", "bias"] },
  // Decision theory
  { id: "expected-utility", name: "Expected value & asymmetric risk", domain: "decision-theory", kind: "leverage", rigor: "proven", structure: "Reversible high-upside bets deserve quick trials; irreversible high-downside actions deserve strong evidence.", conditions: "Payoffs or reversibility differ sharply across outcomes.", test: "Classify the decision as reversible/irreversible and compare worst-case loss vs upside.", tags: ["risk", "rollback", "safe", "experiment", "bet", "reversible", "delete", "migrate", "push", "deploy"] },
  { id: "value-of-information", name: "Value of information", domain: "decision-theory", kind: "leverage", rigor: "proven", structure: "An experiment is only worth running if its outcome could change the decision.", conditions: "Decision cost or uncertainty is nonzero and outcomes map to different actions.", test: "State what you would do differently under each possible test result; if identical, skip it.", tags: ["experiment", "measure", "check", "benchmark", "investigate", "unclear", "decide", "worth", "question"] },
  // Game theory
  { id: "nash-equilibrium", name: "Suboptimal equilibrium", domain: "game-theory", kind: "paradox", rigor: "proven", structure: "Each actor makes a locally sensible choice that locks the group into a worse overall outcome.", conditions: "Actors optimize independently without coordination or shared constraints.", test: "Check whether a coordinated change improves everyone's metric simultaneously.", tags: ["parallel", "conflict", "concurrent", "contention", "quota", "queue", "team", "lock", "race"] },
  // Computer science
  { id: "amdahls-law", name: "Amdahl's law", domain: "computer-science", kind: "principle", rigor: "proven", structure: "Speedup is bounded by the fraction of work that remains serial or untouched.", conditions: "Only a subset of total wall-clock time is being accelerated.", test: "Measure wall-clock breakdown first; compute max possible speedup before optimizing one step.", tags: ["fast", "speed", "parallel", "bottleneck", "latency", "optimize", "profile", "slow", "build", "test"] },
  { id: "cap-tradeoff", name: "Consistency vs availability", domain: "computer-science", kind: "principle", rigor: "proven", structure: "Distributed state under delay or partition must choose between stale reads or blocking.", conditions: "Multiple processes or caches share mutable state without atomic coordination.", test: "Trace what happens when two readers/writers act concurrently or one fails mid-write.", tags: ["cache", "stale", "sync", "concurrent", "state", "offline", "disconnect", "server", "race"] },
  { id: "information-bottleneck", name: "Information bottleneck / rate-distortion", domain: "computer-science", kind: "leverage", rigor: "proven", structure: "Compressing intermediate messages to preserve only task-relevant signal cuts cost without hurting outcomes.", conditions: "Downstream steps receive large raw context where little is decision-relevant.", test: "Compare task success rate with full raw context vs structured summary/delta.", tags: ["context", "token", "summary", "compress", "prompt", "delta", "handoff", "noise", "cut", "signal"] },
  // Optimization
  { id: "diminishing-returns", name: "Law of diminishing returns", domain: "optimization", kind: "principle", rigor: "empirical", structure: "Each additional unit of effort or compute in the same lever yields a smaller gain than the last.", conditions: "A single factor is scaled while other bottlenecks remain fixed.", test: "Plot gain per unit cost across the last two increments; compare against shifting effort to the next bottleneck.", tags: ["train", "more", "scale", "diminishing", "plateau", "marginal", "budget", "compute", "spend", "gain"] },
  { id: "pareto-principle", name: "Pareto principle (80/20)", domain: "optimization", kind: "leverage", rigor: "empirical", structure: "A small fraction of causes, components, or failures drives most of the outcome or cost.", conditions: "Impact is heavily skewed across items rather than uniform.", test: "Rank components or failures by measured impact; check what share the top 20% explain.", tags: ["most", "top", "biggest", "impact", "leverage", "priority", "outperform", "advantage", "pipeline", "where"] },
  { id: "local-minima", name: "Local optimum", domain: "optimization", kind: "failure", rigor: "proven", structure: "Small incremental tweaks stop improving because a larger structural move is needed.", conditions: "Every neighboring tweak worsens the metric even though a qualitatively different approach could beat it.", test: "Try one radically different baseline or jump outside the current parameterization.", tags: ["stuck", "plateau", "local", "tweak", "tune", "repair", "improve", "score"] },
  { id: "pareto-frontier", name: "Pareto frontier", domain: "optimization", kind: "leverage", rigor: "proven", structure: "Competing objectives cannot be collapsed safely to one number; dominate first, then trade off explicitly.", conditions: "Multiple real metrics matter (speed, quality, cost, safety, memory).", test: "Plot candidate solutions across all key metrics and drop strictly dominated options.", tags: ["balance", "speed", "quality", "cost", "memory", "tradeoff", "multi", "pareto", "frontier"] },
  // Coordination & networks
  { id: "brooks-law", name: "Brooks's law", domain: "systems", kind: "failure", rigor: "empirical", structure: "Adding actors to a tightly coupled task raises coordination overhead faster than throughput.", conditions: "Work shares mutable state, interfaces, or context so actors must sync often.", test: "Compare wall-clock time and merge/conflict rate with fewer vs more parallel workers.", tags: ["agent", "worker", "swarm", "parallel", "slow", "team", "more", "overhead", "coordinate", "merge"] },
  { id: "braess-paradox", name: "Braess's paradox", domain: "game-theory", kind: "paradox", rigor: "proven", structure: "Adding an extra shortcut, stage, or option can degrade overall system performance.", conditions: "Independent actors shift toward the new path and create congestion or extra round trips.", test: "Ablate the extra stage or shortcut end-to-end and measure total throughput and quality.", tags: ["stage", "review", "step", "layer", "shortcut", "ablate", "remove", "slow", "swarm", "add"] },
  // Research
  { id: "confounding-variable", name: "Confounding variable", domain: "research", kind: "failure", rigor: "empirical", structure: "Two things changed together, so observed improvement cannot be credited to either one.", conditions: "More than one factor differs between baseline and treatment.", test: "Hold every other variable constant (same commit, seed, inputs, budget) and isolate one change.", tags: ["compare", "ablate", "change", "cause", "why", "experiment", "before", "after", "result", "bench"] },
  { id: "distribution-shift", name: "Distribution shift", domain: "research", kind: "failure", rigor: "empirical", structure: "A method tuned on one dataset or scenario breaks on the real target distribution.", conditions: "Test or training inputs differ systematically from production inputs.", test: "Evaluate on fresh, untouched examples drawn directly from real target usage.", tags: ["generalize", "real", "production", "dataset", "train", "eval", "test", "domain", "shift", "synthetic"] },
];

const RIGORS = new Set(["proven", "empirical", "heuristic", "speculative"]);

/**
 * Retrieves up to `limit` diverse cross-disciplinary pattern candidates matching `text`.
 * Only what really fits by its words: a list filled up with others sends him the wrong way. At most 1 of each domain first, so that they differ.
 */
export function retrievePatterns(text, { limit = 6, maxPerDomain = 1, domains } = {}) {
  const hay = String(text ?? "").toLowerCase(), starts = (tag) => new RegExp(`(?<![a-z])${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(hay);
  const scored = PATTERNS.filter((p) => !domains || domains.includes(p.domain)).map((p) => ({ p, score: p.tags.reduce((n, tag) => n + (starts(tag) ? (tag.includes(" ") ? 2 : 1) : 0), 0) }))
    .filter((x) => x.score).sort((a, b) => b.score - a.score || (b.p.rigor === "proven") - (a.p.rigor === "proven"));
  const out = [], used = new Map();
  for (const { p } of scored) {
    const n = used.get(p.domain) ?? 0;
    if (out.length < limit && n < maxPerDomain) { used.set(p.domain, n + 1); out.push(p); }
  }
  // Room left: the next best that fit.
  for (const { p } of scored) if (out.length < limit && !out.includes(p)) out.push(p);
  return out;
}

/** Ways of thinking for those who work, each only where the text shows that it fits: [who, when, what to do]. The Questioner has the whole catalog. */
const LENSES = [
  ["judge look", /\b(?:flak\w*|intermittent\w*|sometimes|random\w*|nondeterminis\w*|likely|noise)\b/i, "Bayes: how often would you see this if the work were right? Something that also happens then proves little; repeat it before you believe it."],
  ["judge look", /\b(?:several|multiple|different|all) (?:\w+ )?(?:causes|failures|tests|errors)\b|(?:\u2716|FAILED|not ok)[\s\S]*(?:\u2716|FAILED|not ok)/i, "Occam: look first for one cause that explains every failure. If one failure doesn't fit it, there are two."],
  ["tests", /\b(?:network|https?|payments?|migrat\w*|delet\w*|deploy\w*|writes?|saves?|upload\w*|retr(?:y|ies)|crash\w*|backup|queue|lock)\b/i, "Murphy: whatever can fail halfway will. Break it off after each step that changes something, then run it again: nothing lost, nothing done twice."],
  ["plan", /\b(?:slow\w*|faster|speed|performance|optimi[sz]\w*|cheaper|costs?)\b/i, "Pareto and Amdahl: measure which few parts make up most of it, and plan only those. A part that takes 5% can't save more than 5%."],
  ["plan", /\b(?:remov\w+|delet\w+|refactor\w*|simplif\w+|clean ?up|rewrit\w+|legacy)\b/i, "Chesterton's fence: find out why something is there before the plan takes it away."],
  ["plan", /\b(?:score|metrics?|benchmarks?|leaderboard|accuracy)\b/i, "Goodhart: say how the number could rise without the goal getting closer, and make that impossible."],
];
/** The one or two that fit, as an addition to a brief, or "". */
export const lens = (who, text) => {
  const xs = LENSES.filter(([w, when]) => w.split(" ").includes(who) && when.test(String(text ?? ""))).slice(0, 2);
  return xs.length ? `\n\n# Think of this here\n${xs.map(([, , what]) => `- ${what}`).join("\n")}` : "";
};

/**
 * Deterministic evidence gate for Reasoning Pattern Analyzer findings.
 * Rejects any claimed pattern that lacks concrete structural grounding, evidence that conditions hold,
 * a counterargument / false-analogy check, or a falsifiable test.
 */
export function validateFindings(findings) {
  if (!Array.isArray(findings)) return { kept: [], rejected: [] };
  const kept = [];
  const rejected = [];
  const nonEmpty = (v, min = 8) => typeof v === "string" && v.trim().length >= min;
  for (const f of findings) {
    const missing = [];
    if (!nonEmpty(f?.name, 2)) missing.push("name");
    if (!nonEmpty(f?.structure)) missing.push("structure");
    if (!nonEmpty(f?.conditionsHold)) missing.push("conditionsHold");
    if (!nonEmpty(f?.counter)) missing.push("counter");
    if (!nonEmpty(f?.test)) missing.push("test");
    if (!RIGORS.has(f?.rigor)) missing.push("rigor");
    if (missing.length) rejected.push({ name: f?.name ?? "(unnamed)", missing });
    else kept.push({
      name: f.name.trim(),
      domain: String(f.domain ?? "general").trim(),
      kind: String(f.kind ?? "principle").trim(),
      rigor: f.rigor,
      structure: f.structure.trim(),
      conditionsHold: f.conditionsHold.trim(),
      counter: f.counter.trim(),
      test: f.test.trim(),
      ...(f.action && { action: String(f.action).trim() }),
    });
  }
  return { kept, rejected };
}

/** Formats verified findings into a concise, high-signal block for the Lead, Judge, or Fixer. */
export function formatFindings(findings) {
  if (!findings?.length) return "";
  return findings.map((f) =>
    `- [${f.domain} · ${f.kind} · ${f.rigor}] ${f.name}: ${f.structure} ` +
    `Conditions: ${f.conditionsHold} | Counter: ${f.counter} | Test: ${f.test}` +
    (f.action ? ` | Action: ${f.action}` : "")
  ).join("\n");
}
