// What can be chosen in Settings, and what a tap does to the saved lists. No components here.
import { modelName } from "./brands";
import type { Contribute, RunOptions, SwarmConfig } from "./types";

/** What an info button shows: a sentence, then what each choice means. */
export type Info = { text: string; choices?: ReadonlyArray<readonly [string, string]> };

type Part = {
  name: string;
  says: string;
  info: Info;
  /** Plan jobs never do this. */
  onlyBuild?: boolean;
  /** Settings says it is worth keeping on. */
  recommended?: boolean;
  get: (c: RunOptions | SwarmConfig) => boolean | undefined;
  set: (on: boolean) => RunOptions;
};
/** The steps of a run that can be switched off. */
export const PARTS: ReadonlyArray<Part> = [
  { name: "Ask questions", says: "Asks you only what the team can't decide", info: { text: "Asks you only what nobody else can decide: a preference, a taste, a priority, feedback, or a yes to a download. Each question says first where things stand. At most three about the work. Off: the team decides." }, get: (c) => c.ask, set: (ask) => ({ ask }) },
  { name: "Question the plan", says: "The Questioner tests the plan before the work starts", info: { text: "The Questioner questions the Lead's plan and claims with the Socratic method, before any work starts." }, get: (c) => c.council?.debate, set: (debate) => ({ council: { debate } }) },
  { name: "Wildcard", says: "Tries the bold alternative the safe plan passed over", recommended: true, info: { text: "Recommended. One more AI proposes the bold alternative the safe plan passed over, and in a build tries it. Plain code and tests decide whether it wins; when both pass, both are kept to compare." }, get: (c) => c.wildcard, set: (wildcard) => ({ wildcard }) },
  { name: "Hidden tests", says: "Another AI writes tests the builders never see", onlyBuild: true, info: { text: "A model from another company writes tests the workers never see, and runs them on the finished work." }, get: (c) => c.harshTests, set: (harshTests) => ({ harshTests }) },
  { name: "Check each part", says: "Managers look over their workers' work", onlyBuild: true, info: { text: "Each manager reads its workers' work and can order one round of fixes." }, get: (c) => c.laneReview, set: (laneReview) => ({ laneReview }) },
  { name: "Final review", says: "AIs that didn't plan it look for mistakes", onlyBuild: true, info: { text: "Models that didn't plan it read the finished work and report mistakes, which get fixed." }, get: (c) => c.review, set: (review) => ({ review }) },
];
// "Optimize score" (config `improve`) has no switch here: it only does something when the goal is a number, and then it is wanted. `--off score` still turns it off for one job.

// One choice instead of five reasoning settings. The level is the council's; workers go by how hard their task is.
type Effort = SwarmConfig["effort"];
const worker = { easy: "low", medium: "medium", hard: "high" };
export const LEVELS: ReadonlyArray<{ name: string; effort: Effort; says: string }> = [
  { name: "Auto", effort: { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } }, says: "MnM decides per job: quick questions stay fast, hard goals think longer. Best for most." },
  { name: "Low", effort: { council: "low", manager: "low", worker: { easy: "low", medium: "low", hard: "medium" } }, says: "Fastest and cheapest. Good for small, simple jobs." },
  { name: "Medium", effort: { council: "medium", manager: "medium", worker }, says: "Balanced: a bit slower, more careful." },
  { name: "High", effort: { council: "high", manager: "high", worker }, says: "Thinks harder before answering. Slower, uses more of your limits." },
  { name: "Max", effort: { council: "max", manager: "high", worker }, says: "Slowest and dearest. Only for the hardest problems." },
];
/** What the panel shows: three plain choices, Auto in the middle. Medium and Max stay for the command line. */
export const SHOWN: ReadonlyArray<{ name: string; level: string; says: string }> = [
  { name: "Fast", level: "Low", says: "Quick answers that use the least of your limits. For small questions." },
  { name: "Auto", level: "Auto", says: "Each AI thinks as hard as its job needs. Best for almost everyone." },
  { name: "Deep", level: "High", says: "Every AI thinks longer. For hard problems: slower, and uses more of your limits." },
];
/** Which of the three a setting amounts to. Max shows as Deep; Medium, set by command, shows none. */
export const shownOf = (effort: Effort) => {
  const name = LEVELS[levelOf(effort)]?.name;
  return SHOWN.findIndex((s) => s.level === (name === "Max" ? "High" : name));
};
export const LEVEL_INFO: Info = {
  text: "Trade speed for care. Longer thinking catches more mistakes, but takes longer and uses more of your AI limits.",
  choices: [
    ["Fast", "Small questions."],
    ["Auto", "Most jobs. MnM picks per step."],
    ["Deep", "Hard problems, when being right matters most."],
  ],
};
/** The place of the level that these settings amount to, or -1. */
export const levelOf = (effort: Effort) => LEVELS.findIndex((l) => l.effort.council === effort.council);

/** With the real numbers: what happens when little of a limit is left. */
export const providersInfo = ({ council, manager, worker }: SwarmConfig["quotaFloor"]): Info => ({
  text: "What you have in T3 Code. Switch one off and MnM never uses it; open it for single models. The ring is how much of your limit is left. Below this, another AI takes the job:",
  choices: [
    ["Council", `Needs ${council}% left.`],
    ["Reviewers", `Need ${council}% left.`],
    ["Managers", `Need ${manager}% left.`],
    ["Workers", `Need ${worker}% left.`],
  ],
});
export const REVIEWERS_INFO: Info = { text: "The Reviewer, the Referee and the Judge check the work. Best from another company than the planner." };
/** The plain version is extra: nothing is left out of the full one. */
/** What stands under a role nobody was picked for. The Wildcard's suggestion only names a model that is there. */
export const picksNote = (role: string, usable: ReadonlyArray<{ readonly id: string }>) => {
  const neon = role === "wildcard" ? usable.find((m) => /gemini.*neon/i.test(m.id)) : undefined;
  return neon ? `MnM picks · suggests ${modelName(neon.id)} (medium)` : "MnM picks who";
};
export const SIMPLE_INFO: Info = { text: "A small AI says in a few plain sentences what came out, and chats answer the same way. The full answer stays one tap away. A few cents a job." };
export const SHOW_INFO: Info = { text: "After a job, and after its long steps, MnM writes a short report: mostly pictures of what changed and why. Open it here, or ask your agent for it. At most one small AI call a job." };
export const FREE_INFO: Info = { text: "Models that cost nothing. Their makers may train on what you send, so switch this off for private code." };
export const UPDATE_INFO: Info = { text: "A new version that passes its tests installs itself between jobs. If it fails, yours stays." };

/** May agents improve MnM itself. */
export const CONTRIBUTE: ReadonlyArray<{ name: string; value: Contribute }> = [
  { name: "Off", value: "off" },
  { name: "Ask me", value: "ask" },
  { name: "Auto", value: "auto" },
];
export const CONTRIBUTE_INFO: Info = {
  text: "This controls public reports on MnM’s GitHub under your name. Reports include a few sentences, MnM and Node versions and your kind of computer. A privacy check runs first. Builds and tests of MnM require a separate --develop command in your terminal. Needs gh, signed in.",
  choices: [
    ["Off", "Nothing is sent, only noted here."],
    ["Ask me", "You read it first, and say yes."],
    ["Auto", "Sent by itself, unless it might hold something private."],
  ],
};
export const SHARE_INFO: Info = {
  text: "Puts what MnM learned about this project in the folder mnm-notes, so it travels with your commits. Anyone who can read the repo can read it. Keys and your folders are left out.",
};

export const slug = (id: string) => id.slice(id.indexOf(":") + 1);
export const matches = (pattern: string, model: string) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
    "i",
  ).test(model);

/** Whether a role's list names this model. One on the user's own computer has to be named itself: "*deepseek*" doesn't mean it. */
export const allows = (list: ReadonlyArray<string>, m: { id: string; local?: string }) =>
  list.some((p) => !(m.local && p.startsWith("*")) && (matches(p, slug(m.id)) || matches(p, m.id)));

/** What to say under a model's name, or null. */
export const about = (m: { free?: boolean; local?: string }) => (m.local ? `On your computer${m.local === "off" ? ", switched off now" : ""}` : m.free ? "Free" : null);

export const isOff = (config: SwarmConfig, id: string) =>
  (config.off ?? []).some((p) => matches(p, id) || matches(p, slug(id)));

/** The off list after switching one model of one provider. `ids` are all the models there are. */
export function switchModel(off: ReadonlyArray<string>, ids: ReadonlyArray<string>, id: string, on: boolean): string[] {
  if (!on) return [...new Set([...off, id])];
  const hit = (p: string, m: string) => matches(p, m) || matches(p, slug(m));
  // A pattern that covers more than this model keeps covering the others.
  return [...new Set(off.flatMap((p) => (hit(p, id) ? ids.filter((m) => m !== id && hit(p, m)) : [p])))];
}

/** The role's list after switching one model. Patterns for models that aren't here now are kept. */
export function toggleModel(
  list: ReadonlyArray<string>,
  models: ReadonlyArray<string>,
  model: string,
  allowed = list.some((p) => matches(p, model)),
): string[] {
  if (!allowed) return [...list, model];
  if (list.includes(model)) return list.filter((p) => p !== model);
  const next = list.flatMap((p) => {
    const hits = models.filter((m) => matches(p, m));
    return hits.includes(model) ? hits.filter((m) => m !== model) : [p];
  });
  return [...new Set(next)];
}

export const providerOf = (m: { id: string; provider?: string }) => m.provider ?? m.id.split(":")[0] ?? "";
