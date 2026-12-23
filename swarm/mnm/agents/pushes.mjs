// The questions that push: they look for no mistake, but ask of every plan and answer whether it can be had better, faster or cheaper.
// Asking takes no intelligence, so code asks them, in the Questioner's name, in the turn where the Lead settles the points anyway.
// They are asked once in a run, only of the Lead, and he takes one at most: good enough is an answer, and nobody else is sent optimizing.
// Pure, because the panel shows the same list. The user changes it in Settings, under the rules (`pushes` in swarm.json).

/** [what it is about, the question]. */
const STANDARD = [
  ["better", "Can this be made better while it keeps the original goal and quality, or raises them?"],
  ["faster", "Is anything here slow enough to matter? If so, can it be 100 times faster? Be optimistic."],
  ["cheaper", "Does anything here cost enough to matter? If so, can it be much cheaper without getting worse?"],
  ["the bottleneck", "What is the one bottleneck, the step that would change the result most if it were free? Does this go at it?"],
  ["the ceiling", "What is the ceiling here, and what sets it: a real limit, or only a habit?"],
  ["a way of its own", "What would a way of doing this look like that nobody else uses, and that wins because of it?"],
];
export const PUSHES = STANDARD.map(([, q]) => q);
/** Every one costs the Lead an answer, so the list stays short. */
export const MAX_PUSHES = 10, PUSH_LENGTH = 240;

const about = (q) => STANDARD.find(([, s]) => s === q)?.[0] ?? (q.length <= 60 ? q : `${q.slice(0, 59).trimEnd()}…`);

/** The list as points for the Lead, each to be ruled on like any other. An empty list turns them off. */
export const pushPoints = (list = PUSHES) =>
  [...new Set(list.map((q) => q.trim()).filter(Boolean))].slice(0, MAX_PUSHES).map((q) => ({ from: "Questioner", stance: "refine", push: true, about: about(q), text: q }));
