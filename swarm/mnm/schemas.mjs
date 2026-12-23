// The shape of every answer an agent gives, and of the run's result. T3 checks them, so code can rely on the fields.
// `Schema` is a global that T3 sets before it loads the workflow and its helpers, so only the workflow can import this.
const S = Schema;
const Text = S.String;
const list = (x) => S.Array(x);
const maybe = (x) => S.optional(x);
/** What a council member or manager returns: its own fields, plus a sentence for plain mode. */
const talk = (fields) => S.Struct({ ...fields, plain: maybe(Text) });

// ---- The council ----

const Stance = S.Literals(["agree", "dispute", "refine"]);
/** What a model for some work should be like: 1 to 5 each, 3 is normal. weighOf in router.mjs makes it safe. */
const Weigh = S.Struct({ smart: maybe(S.Number), fast: maybe(S.Number), cheap: maybe(S.Number), focus: maybe(list(Text)) });
export const Dispatch = S.Struct({ weigh: maybe(Weigh), size: S.Literals(["small", "normal", "large"]), why: Text, search: maybe(S.Boolean), reasoning: S.Literals(["low", "medium", "high", "max"]) });
/** A pattern of reasoning the Questioner found at work, with what shows it. patterns.mjs drops one without evidence, a counterargument or a test. */
export const PatternFinding = S.Struct({
  name: Text,
  domain: Text,
  kind: S.Literals(["failure", "principle", "leverage", "paradox", "law"]),
  rigor: S.Literals(["proven", "empirical", "heuristic", "speculative"]),
  structure: Text,
  conditionsHold: Text,
  counter: Text,
  test: Text,
  action: maybe(Text),
});
/** One turn of the Questioner: his next question, or the end of the talk, with the patterns of reasoning he found at work. */
export const Ask = talk({ tests: maybe(Text), question: maybe(Text), where: maybe(Text), weak: maybe(Text), findings: maybe(list(PatternFinding)) });
/** One optional preference or feedback question for the user, with plain context. */
export const UserQuestion = S.Struct({ context: Text, question: Text, choices: maybe(list(Text)) });
/** Verdicts from the independent question-vetting gate before anything reaches the user. */
export const Vetted = S.Struct({
  verdicts: list(S.Struct({ n: S.Number, keep: S.Boolean, reason: Text, context: maybe(Text), question: maybe(Text), choices: maybe(list(Text)) })),
});
export const Reply = talk({ answer: Text });
export const Found = talk({
  found: list(S.Struct({ what: Text, where: Text, effect: Text })), dealbreaker: maybe(Text),
  tools: maybe(list(S.Struct({ name: Text, url: Text, install: Text, why: Text }))),
});

const Task = S.Struct({
  id: Text, title: Text, instructions: Text, files: list(Text), needs: list(Text),
  difficulty: S.Literals(["easy", "medium", "hard"]), model: Text, weigh: maybe(Weigh),
});
const planned = {
  summary: Text, contract: Text, acceptance: list(Text), already: maybe(Text),
  lanes: list(S.Struct({ id: Text, title: Text, goal: Text, tasks: list(Task) })),
  way: maybe(Text), leave: maybe(list(S.Struct({ step: S.Literals(["hidden tests"]), why: Text }))),
  measure: maybe(S.Struct({ command: Text, better: S.Literals(["higher", "lower"]), files: list(Text), target: maybe(S.Number), cases: maybe(list(Text)), held: maybe(list(Text)) })),
};
export const Plan = talk({ ...planned, questions: maybe(list(UserQuestion)) });
export const Settled = talk({ ...planned, rulings: list(S.Struct({ n: S.Number, stance: Stance, text: Text })) });

// ---- Plan mode: an answer instead of a build ----

export const AskedStatus = S.Literals(["supported", "mixed", "failed"]);
export const LeadStrength = S.Literals(["established", "suggestive", "thin"]);
export const BestLead = S.Struct({ finding: Text, scope: Text, effect: Text, strength: LeadStrength, verifyNext: Text, failure: maybe(Text) });
const NearMiss = S.Struct({ name: Text, model: Text, angle: Text, idea: Text, score: S.Number, spread: S.Number, note: maybe(Text) });
/** New ideas for a better score, one line each. */
export const Ideas = talk({ ideas: list(Text) });
const Claim = S.Struct({ text: Text, how: Text, basis: maybe(S.Literals(["measured", "source", "argued"])), check: maybe(Text) });
const decided = {
  decision: Text, why: Text, claims: list(Claim), rejected: list(S.Struct({ option: Text, why: Text })),
  unsure: list(Text), next: list(Text), worktree: Text,
  askedStatus: maybe(AskedStatus), bestLead: maybe(BestLead),
  closed: maybe(list(S.Struct({ note: Text, proof: Text }))), // what earlier runs left open and this one settled
};
export const Decision = talk({ ...decided, questions: maybe(list(UserQuestion)) });
export const Tried = talk({ result: S.Literals(["for", "less", "against", "unclear"]), weight: maybe(S.Literals(["solid", "thin"])), found: Text, worktree: Text });
/** The Wildcard's bold alternative. Without an `idea` it passes: the safe way is the boldest sound one already. */
const bold = { worktree: maybe(Text), idea: maybe(Text), whyBetter: maybe(Text), disprove: maybe(Text), cheapTest: maybe(Text), shown: maybe(Text) };
export const WildcardIdea = talk(bold);
/** `changed`: whether the decision itself is another one now, so that it is worth testing again. `keep`: the numbers of the claims that stay, so that `claims` is only what is new. `tests`: experiments for the helpers, so that the Lead doesn't run them. */
export const Final = talk({
  ...decided, changed: maybe(S.Boolean), keep: maybe(list(S.Number)), rulings: list(S.Struct({ n: S.Number, stance: Stance, text: Text })),
  tests: maybe(list(S.Struct({ ask: Text, steps: list(Text), against: Text, careful: maybe(Text) }))),
});
export const Tested = talk({
  verdicts: list(S.Struct({ n: S.Number, state: S.Literals(["held", "broken", "unclear"]), how: Text, but: maybe(Text), matters: maybe(S.Boolean) })), worktree: maybe(Text),
});
export const Answer = S.Struct({
  decision: Text, why: Text, claims: list(S.Struct({ text: Text, state: S.Literals(["checked", "wrong", "unsure"]), mark: Text, how: Text, check: maybe(Text) })),
  rejected: list(S.Struct({ option: Text, why: Text })), unsure: list(Text), next: list(Text), proof: maybe(Text),
  askedStatus: maybe(AskedStatus), bestLead: maybe(BestLead),
});

/** What the Librarian found in the files. */
export const Cards = S.Struct({ cards: list(S.Struct({ file: Text, what: Text, parts: list(S.Struct({ name: Text, does: Text })), careful: maybe(Text) })), page: Text });

/** What is known, sorted by the Librarian. `from` are numbers of notes. */
export const Topics = S.Struct({ topics: list(S.Struct({ title: Text, short: Text, lines: list(S.Struct({ text: Text, from: list(S.Number) })) })) });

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
export const Ruling = talk({ wrongTests: list(S.Struct({ file: Text, test: maybe(Text), reason: Text })), broken: list(Text), where: maybe(list(S.Struct({ n: S.Number, files: list(Text) }))) });
export const Review = talk({
  verdict: S.Literals(["PASS", "FIX"]),
  findings: list(S.Struct({ file: Text, line: S.Number, problem: Text, proof: Text, missing: maybe(S.Boolean) })),
  closed: maybe(list(S.Struct({ note: Text, proof: Text }))),
});
/** Steps that don't follow, from Aristotle. */
export const Gaps = talk({ gaps: list(S.Struct({ from: maybe(list(S.Number)), step: Text, flaw: Text, unless: Text })) });
/** What keeps repairs from working. */
export const Cause = talk({ cause: maybe(Text), where: maybe(Text), shown: maybe(Text), ruledOut: maybe(list(Text)) });
export const Verdicts = talk({ verdicts: list(S.Struct({ n: S.Number, real: S.Boolean, reason: Text })) });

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
