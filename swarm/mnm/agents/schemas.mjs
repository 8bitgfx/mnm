// The shape of every answer an agent gives, and of the run's result. T3 checks them, so code can rely on the fields.
// `Schema` is a global that T3 sets before it loads the workflow and its helpers, so only the workflow can import this.
const S = Schema;
const Text = S.String;
const list = (x) => S.Array(x);
const maybe = (x) => S.optional(x);

// ---- The council ----

const Stance = S.Literals(["agree", "dispute", "refine"]);
/** What a model for some work should be like: 1 to 5 each, 3 is normal. weighOf in router.mjs makes it safe. */
const Weigh = S.Struct({ smart: maybe(S.Number), fast: maybe(S.Number), cheap: maybe(S.Number), focus: maybe(list(Text)) });
export const Dispatch = S.Struct({ weigh: maybe(Weigh), size: S.Literals(["small", "normal", "large"]), why: Text, search: maybe(S.Boolean), reasoning: S.Literals(["low", "medium", "high", "max"]),
  experts: maybe(list(S.Struct({ field: Text, eyes: Text }))), methods: maybe(list(Text)), risks: maybe(list(Text)), uses: maybe(list(Text)), // what `called` in specialists.mjs makes safe
});
/** Which questions that push are relevant to this draft, and what shows it. */
export const Fits = S.Struct({ fits: list(S.Struct({ n: S.Number, shows: Text })) });
/** One turn of the Questioner: his next question and what it puts to the test, or the end of the talk. He asks, so there is no field for an analysis. */
export const Ask = S.Struct({ tests: maybe(Text), question: maybe(Text), about: maybe(S.Literals(["goal", "idea", "evidence", "fit", "detail"])), where: maybe(Text), weak: maybe(Text) });
/** One optional preference or feedback question for the user, with plain context. */
export const UserQuestion = S.Struct({ context: Text, question: Text, choices: maybe(list(Text)) });
/** Verdicts from the independent question-vetting gate before anything reaches the user. */
export const Vetted = S.Struct({
  verdicts: list(S.Struct({ n: S.Number, keep: S.Boolean, reason: Text, context: maybe(Text), question: maybe(Text), choices: maybe(list(Text)) })),
});
export const Reply = S.Struct({ answer: Text });
export const Found = S.Struct({
  found: list(S.Struct({ what: Text, where: Text, effect: Text })), dealbreaker: maybe(Text),
  tools: maybe(list(S.Struct({ name: Text, url: Text, why: Text, registry: S.Literals(["npm", "pypi", "crates", "other"]), package: Text, version: Text, as: S.Literals(["dependency", "dev", "run"]) }))),
});
/** The answer of whoever decides on a request for permission; approver.mjs says what each is and turns down one that says too little. */
export const Approval = S.Struct({ what: Text, adds: Text, worst: Text, needs: list(Text), fact: S.Number, reason: Text, verdict: S.Literals(["allow", "deny", "ask_user"]) });

const Level = S.Literals(["easy", "medium", "hard"]);
const Task = S.Struct({
  id: Text, title: Text, instructions: Text, files: list(Text), needs: list(Text),
  difficulty: Level, model: Text, weigh: maybe(Weigh), expert: maybe(Text),
});
/** What the Lead changes while the plan is built. Nothing at all is the usual answer. */
export const Change = S.Struct({
  why: maybe(Text), drop: maybe(list(S.Struct({ id: Text, why: Text }))), contract: maybe(Text),
  change: maybe(list(S.Struct({ id: Text, instructions: Text, files: maybe(list(Text)), difficulty: maybe(Level) }))),
  add: maybe(list(S.Struct({ id: Text, title: Text, instructions: Text, files: list(Text), needs: maybe(list(Text)), difficulty: Level, expert: maybe(Text) }))),
});
const planned = {
  summary: Text, contract: Text, acceptance: list(Text), already: maybe(Text),
  lanes: list(S.Struct({ id: Text, title: Text, goal: Text, tasks: list(Task) })),
  chose: maybe(list(S.Struct({ what: Text, over: Text, why: Text, wrongIf: Text }))), way: maybe(Text), leave: maybe(list(S.Struct({ step: S.Literals(["hidden tests"]), why: Text }))),
  measure: maybe(S.Struct({ command: Text, better: S.Literals(["higher", "lower"]), files: list(Text), target: maybe(S.Number), cases: maybe(list(Text)), held: maybe(list(Text)) })),
};
export const Plan = S.Struct({ ...planned, questions: maybe(list(UserQuestion)) });
export const Settled = S.Struct({ ...planned, rulings: list(S.Struct({ n: S.Number, stance: Stance, text: Text })) });

// ---- Plan mode: an answer instead of a build ----

export const AskedStatus = S.Literals(["supported", "mixed", "failed"]);
export const LeadStrength = S.Literals(["established", "suggestive", "thin"]);
export const BestLead = S.Struct({ finding: Text, scope: Text, effect: Text, strength: LeadStrength, verifyNext: Text, failure: maybe(Text) });
const NearMiss = S.Struct({ name: Text, model: Text, angle: Text, idea: Text, score: S.Number, spread: S.Number, note: maybe(Text) });
/** New ideas for a better score, one line each. */
export const Ideas = S.Struct({ ideas: list(Text) });
const Claim = S.Struct({ text: Text, how: Text, basis: maybe(S.Literals(["measured", "source", "argued"])), check: maybe(Text), fails: maybe(Text) });
const decided = {
  decision: Text, why: Text, claims: list(Claim), rejected: list(S.Struct({ option: Text, why: Text })),
  unsure: list(Text), next: list(Text), worktree: Text,
  askedStatus: maybe(AskedStatus), bestLead: maybe(BestLead),
  closed: maybe(list(S.Struct({ note: Text, proof: Text }))), // what earlier runs left open and this one settled
};
export const Decision = S.Struct({ ...decided, questions: maybe(list(UserQuestion)) });
export const Tried = S.Struct({ result: S.Literals(["for", "less", "against", "unclear"]), weight: maybe(S.Literals(["solid", "thin"])), found: Text, spotted: maybe(list(Text)), worktree: Text });
/** The Wildcard's bold alternative. Without an `idea` it passes: the safe way is the boldest sound one already. */
const bold = { worktree: maybe(Text), idea: maybe(Text), whyBetter: maybe(Text), disprove: maybe(Text), cheapTest: maybe(Text), shown: maybe(Text) };
export const WildcardIdea = S.Struct(bold);
/** `changed`: whether the decision itself is another one now, so that it is worth testing again. `keep`: the numbers of the claims that stay, so that `claims` is only what is new. `tests`: experiments for the helpers, so that the Lead doesn't run them. */
export const Final = S.Struct({
  ...decided, changed: maybe(S.Boolean), keep: maybe(list(S.Number)), rulings: list(S.Struct({ n: S.Number, stance: Stance, text: Text })),
  tests: maybe(list(S.Struct({ ask: Text, steps: list(Text), against: Text, careful: maybe(Text) }))),
});
export const Tested = S.Struct({
  verdicts: list(S.Struct({ n: S.Number, state: S.Literals(["held", "broken", "unclear"]), how: Text, but: maybe(Text), matters: maybe(S.Boolean) })), missed: maybe(list(Text)), spotted: maybe(list(Text)), worktree: maybe(Text),
});
export const Answer = S.Struct({
  decision: Text, why: Text, claims: list(S.Struct({ text: Text, state: S.Literals(["checked", "wrong", "unsure"]), mark: Text, how: Text, check: maybe(Text) })),
  rejected: list(S.Struct({ option: Text, why: Text })), unsure: list(Text), next: list(Text), proof: maybe(Text),
  askedStatus: maybe(AskedStatus), bestLead: maybe(BestLead),
});

/** What the Librarian found in the files. */
export const Cards = S.Struct({ cards: list(S.Struct({ file: Text, what: Text, parts: list(S.Struct({ name: Text, does: Text })), careful: maybe(Text) })), page: Text });

/** What is known, sorted by the Librarian. `from`, `old` and `by` are numbers of notes. `outdated`: `by` took the place of `old`. `links`: two pages where one changes what the other means. */
export const Topics = S.Struct({
  topics: list(S.Struct({ title: Text, short: Text, lines: list(S.Struct({ text: Text, from: list(S.Number) })) })),
  outdated: maybe(list(S.Struct({ old: S.Number, by: S.Number, why: Text }))), links: maybe(list(S.Struct({ one: Text, other: Text, why: Text, from: list(S.Number) }))),
});

/** The outcome in plain words, from the Explainer. */
export const Simple = S.Struct({
  answer: Text, why: list(Text), sure: Text, next: maybe(Text), askedStatus: maybe(AskedStatus), bestLead: maybe(BestLead),
  name: maybe(Text), changes: maybe(list(S.Struct({ before: Text, now: Text, why: Text }))),
  how: maybe(Text), left: maybe(list(Text)),
});

// ---- Builders ----

export const Work = S.Struct({
  worktree: Text, summary: Text, already: maybe(Text), tell: maybe(Text), learned: maybe(Text), skill: maybe(S.Struct({ title: Text, steps: Text })),
  wrong: maybe(list(S.Struct({ note: Text, proof: Text }))), blocked: maybe(Text),
});

// ---- Tests and review ----

export const Evil = S.Struct({ worktree: Text, summary: Text, command: Text, blocked: maybe(Text) });
export const Ruling = S.Struct({ wrongTests: list(S.Struct({ file: Text, test: maybe(Text), reason: Text })), broken: list(Text), where: maybe(list(S.Struct({ n: S.Number, files: list(Text) }))) });
export const Review = S.Struct({
  verdict: S.Literals(["PASS", "FIX"]),
  findings: list(S.Struct({ file: Text, line: S.Number, problem: Text, proof: Text, missing: maybe(S.Boolean) })),
  closed: maybe(list(S.Struct({ note: Text, proof: Text }))),
});
/** Steps that don't follow, from Aristotle. */
export const Gaps = S.Struct({ gaps: list(S.Struct({ from: maybe(list(S.Number)), step: Text, flaw: Text, unless: Text })) });
/** What keeps repairs from working. */
/** `premise`: what every failed repair took for granted. `holds`: "true" or "false", then what was run and what it showed. `next`: the experiment that would decide it. */
export const Cause = S.Struct({ cause: maybe(Text), where: maybe(Text), shown: maybe(Text), ruledOut: maybe(list(Text)), premise: maybe(Text), holds: maybe(Text), next: maybe(Text) });
export const Verdicts = S.Struct({ verdicts: list(S.Struct({ n: S.Number, real: S.Boolean, reason: Text })) });

// ---- The run itself ----

export const Payload = S.Struct({
  project: Text, goal: Text, options: maybe(S.Any),
  notes: maybe(Text), // what the agent that hands the work over already knows
  notesFile: maybe(Text), // the same when it is long: the file it is in
  from: maybe(S.Literals(["user", "agent"])),
  explain: maybe(Text), // only put the outcome of this earlier run in plain words
  wake: maybe(Text), // the T3 Code thread that gets a message when the run ends
  thread: maybe(Text), // the T3 Code thread it was started from, so the panel can show a chat its own jobs
  parent: maybe(Text), // the finished run this one goes on from (carry.mjs)
});
export const Result = S.Struct({
  branch: Text, ok: S.Boolean, summary: Text, size: Text, checks: list(Text), unfinished: list(Text),
  droppedTests: list(Text), openFindings: list(Text), notes: list(Text), unproven: list(Text),
  score: maybe(S.Struct({ before: S.NullOr(S.Number), after: S.NullOr(S.Number), tries: S.Number, archive: maybe(list(NearMiss)) })), answer: maybe(Answer),
  askedStatus: maybe(AskedStatus), bestLead: maybe(BestLead),
});
