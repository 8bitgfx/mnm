// What can be chosen in Settings, and what a tap does to the saved lists. No components here.
import { modelName } from "./brands";
import type { Contribute, RunOptions, SwarmConfig } from "./types";

/** What an info button shows: a sentence, then what each choice means. */
export type Info = { text: string; choices?: ReadonlyArray<readonly [string, string]> };

type Part = {
  name: string;
  info: Info;
  /** Plan jobs never do this. */
  onlyBuild?: boolean;
  get: (c: RunOptions | SwarmConfig) => boolean | undefined;
  set: (on: boolean) => RunOptions;
};
/** The steps of a run that can be switched off. */
export const PARTS: ReadonlyArray<Part> = [
  { name: "Ask questions", info: { text: "The Questioner asks you one question, then why about your answer, until a weak point shows. At most five. Off: he only questions the Lead." }, get: (c) => c.ask, set: (ask) => ({ ask }) },
  { name: "Plan debate", info: { text: "The Questioner questions the Lead the same way before any work starts." }, get: (c) => c.council?.debate, set: (debate) => ({ council: { debate } }) },
  { name: "Wildcard", info: { text: "Recommended. One extra AI proposes and tries a bold alternative the safe plan passed over; plain code and tests decide if it wins." }, get: (c) => c.wildcard, set: (wildcard) => ({ wildcard }) },
  { name: "Hidden tests", onlyBuild: true, info: { text: "A model from another company writes tests the workers never see, and runs them on the finished work." }, get: (c) => c.harshTests, set: (harshTests) => ({ harshTests }) },
  { name: "Manager checks", onlyBuild: true, info: { text: "Each manager reads its workers' work and can order one round of fixes." }, get: (c) => c.laneReview, set: (laneReview) => ({ laneReview }) },
  { name: "Final review", onlyBuild: true, info: { text: "Models that didn't plan it read the finished work and report mistakes, which get fixed." }, get: (c) => c.review, set: (review) => ({ review }) },
];
// "Optimize score" (config `improve`) has no switch here: it only does something when the goal is a number, and then it is wanted. `--off score` still turns it off for one job.

// One choice instead of five reasoning settings. The level is the council's; workers go by how hard their task is.
type Effort = SwarmConfig["effort"];
const worker = { easy: "low", medium: "medium", hard: "high" };
export const LEVELS: ReadonlyArray<{ name: string; effort: Effort }> = [
  { name: "Auto", effort: { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } } },
  { name: "Low", effort: { council: "low", manager: "low", worker: { easy: "low", medium: "low", hard: "medium" } } },
  { name: "Medium", effort: { council: "medium", manager: "medium", worker } },
  { name: "High", effort: { council: "high", manager: "high", worker } },
  { name: "Max", effort: { council: "max", manager: "high", worker } },
];
export const LEVEL_INFO: Info = {
  text: "How long models think. Higher is smarter, slower, and uses more of your limits.",
  choices: [
    ["Auto", "MnM picks, by how tricky the goal is."],
    ["Low to Max", "For the council and managers. Workers go by how hard their task is."],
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
export const REVIEWERS_INFO: Info = { text: "The Reviewer, the Referee and the Judge check the work. Best from another company than the planner. Research asks them too, once you picked them." };
/** What stands under a role nobody was picked for. The Wildcard's suggestion only names a model that is there. */
export const picksNote = (role: string, usable: ReadonlyArray<{ readonly id: string }>) => {
  const neon = role === "wildcard" ? usable.find((m) => /gemini.*neon/i.test(m.id)) : undefined;
  return neon ? `MnM picks · suggests ${modelName(neon.id)} (medium)` : "MnM picks";
};
/** The plain version is extra: nothing is left out of the full one. */
export const SIMPLE_INFO: Info = { text: "A small AI says in a few plain sentences what came out, and chats answer the same way. The full answer stays one tap away. A few cents a job." };
export const FREE_INFO: Info = { text: "Models that cost nothing. Their makers may train on what you send, so switch this off for private code." };
export const UPDATE_INFO: Info = { text: "A new version that passes its tests installs itself between jobs. If it fails, yours stays." };

/** May agents improve MnM itself. */
export const CONTRIBUTE: ReadonlyArray<{ name: string; value: Contribute }> = [
  { name: "Off", value: "off" },
  { name: "Ask me", value: "ask" },
  { name: "Auto", value: "auto" },
];
export const CONTRIBUTE_INFO: Info = {
  text: "Agents report and fix problems in MnM itself. Sent: a few sentences, the MnM and Node versions, your kind of computer and the change to MnM's code. It is public on MnM's GitHub, under your name; a check keeps your projects out. Needs gh, signed in.",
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

/**
 * The list as plain names, in the same order. Research can't read patterns such as "gpt-*".
 * A name that isn't here now stays; a pattern for nobody goes.
 */
export const plainList = (list: ReadonlyArray<string>, models: ReadonlyArray<string>): string[] => [
  ...new Set(list.flatMap((p) => (p.includes("*") ? models.filter((m) => matches(p, m)) : [p]))),
];

export const providerOf = (m: { id: string; provider?: string }) => m.provider ?? m.id.split(":")[0] ?? "";
