// What can be chosen in Settings, for every run and for the next one, and what a tap does to the saved lists. No components here.
import type { Contribute, Mode, RunOptions, SwarmConfig } from "./types";

/** What an info button shows: a sentence, then what each choice means. */
export type Info = { text: string; choices?: ReadonlyArray<readonly [string, string]> };

type Part = {
  name: string;
  info: Info;
  /** Small jobs leave this out, whatever the switch says. */
  notSmall?: boolean;
  /** Plan jobs never do this. */
  onlyBuild?: boolean;
  get: (c: RunOptions | SwarmConfig) => boolean | undefined;
  set: (on: boolean) => RunOptions;
};
/** The steps of a run that can be switched off. */
export const PARTS: ReadonlyArray<Part> = [
  { name: "Ask questions", info: { text: "The Questioner asks you one question, then asks why about your answer, and so on until a weak point shows. At most five, and you can stop any time. In a build the team may also ask when something stands in the way. Off: nobody asks you anything, and he only questions the Lead." }, get: (c) => c.ask, set: (ask) => ({ ask }) },
  { name: "Plan debate", info: { text: "The Questioner questions the Lead the same way, until a weak point shows. Meanwhile the Scout checks the plan against the facts. The Lead then settles both before any work starts." }, notSmall: true, get: (c) => c.council?.debate, set: (debate) => ({ council: { debate } }) },
  { name: "Hidden tests", onlyBuild: true, info: { text: "A model from another company writes tests the workers never see, then runs them on the finished work. Catches work that only looks done." }, get: (c) => c.harshTests, set: (harshTests) => ({ harshTests }) },
  { name: "Manager checks", onlyBuild: true, info: { text: "Each manager reads what its workers made and can order one round of fixes." }, notSmall: true, get: (c) => c.laneReview, set: (laneReview) => ({ laneReview }) },
  { name: "Optimize score", onlyBuild: true, info: { text: "When your goal is a number, like the fastest or the shortest, several models compete to beat the best score. Does nothing for other goals." }, get: (c) => c.improve, set: (improve) => ({ improve }) },
  { name: "Final review", onlyBuild: true, info: { text: "Models that didn't write the plan read the finished work and report mistakes, which then get fixed. One reviewer on small jobs, two on others." }, get: (c) => c.review, set: (review) => ({ review }) },
];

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
  text: "How long models think before they answer. Higher is smarter, but slower and uses more of your limits.",
  choices: [
    ["Auto", "MnM picks one, by how tricky your goal is."],
    ["Low", "Council and managers low. Workers low, or medium for hard tasks."],
    ["Medium", "Council and managers medium. Workers low to high, by how hard the task is."],
    ["High", "Council and managers high. Workers low to high."],
    ["Max", "Council max, managers high. Workers low to high."],
  ],
};
/** The place of the level that these settings amount to, or -1. */
export const levelOf = (effort: Effort) => LEVELS.findIndex((l) => l.effort.council === effort.council);

/** With the real numbers: what happens when little of a limit is left. */
export const providersInfo = ({ council, manager, worker }: SwarmConfig["quotaFloor"]): Info => ({
  text: "What you have connected in T3 Code. The ring is the % of your limit that is left. Switch a provider off and MnM never uses it, or open it to switch off single models. MnM keeps a bit of each limit for you. With less left than this, another AI that is allowed takes the job. If there is none, MnM waits or tells you.",
  choices: [
    ["Council", `Needs ${council}% left.`],
    ["Reviewers", `Need ${council}% left.`],
    ["Managers", `Need ${manager}% left.`],
    ["Workers", `Need ${worker}% left.`],
    ["Picked by hand", "The AIs you pick for one job go on until nothing is left."],
  ],
});
export const REVIEWERS_INFO: Info = { text: "Check the work: the Reviewer, the Referee and the Judge. MnM prefers one from another company than the AI that planned it, so keep two companies on. Agents that use MnM for research ask these too, once you have picked them yourself." };
/** The plain version is extra: nothing is left out of the full one. */
export const SIMPLE_INFO: Info = { text: "When a run ends, a small AI says in a few plain sentences what came out, how sure it is and what to do first. When you chat with an AI, it answers the same way. The full answer is always one tap away. Costs a few cents of your limits for each run." };
export const FREE_INFO: Info = { text: "Models that cost nothing. Their makers may train on what you send, so switch this off for private code." };
export const UPDATE_INFO: Info = { text: "When a new version of MnM passes its tests, it installs itself while no job is running. If it doesn't work, the version you have stays." };

/** Answer a question, or make something. */
export const MODES: ReadonlyArray<{ name: string; value: Mode }> = [
  { name: "Plan", value: "plan" },
  { name: "Build", value: "build" },
];
export const MODE_INFO: Info = {
  text: "What a new job starts as. You can change it for each job, next to the box where you type it.",
  choices: [
    ["Plan", "The council answers, and a model from another company tries to prove it wrong. Takes minutes. Nothing is built."],
    ["Build", "The whole team makes it. For big things, mostly from scratch. Takes much longer."],
  ],
};
export const modeOf = (o: RunOptions, c: SwarmConfig | null): Mode => o.mode ?? c?.mode ?? "plan";
/** How much team a job gets. */
export const SIZES: ReadonlyArray<{ name: string; size: RunOptions["size"] }> = [
  { name: "Auto", size: undefined },
  { name: "Small", size: "small" },
  { name: "Normal", size: "normal" },
  { name: "Large", size: "large" },
];
export const SIZE_INFO: Info = {
  text: "How many agents work on it.",
  choices: [
    ["Auto", "MnM reads your goal and project, and picks one."],
    ["Small", "The Lead plans alone, often for a single worker. One reviewer. No debate, no manager checks."],
    ["Normal", "Debate, managers with their own workers, and two reviewers."],
    ["Large", "Like Normal, but split into more parts, and managers plan their own tasks."],
  ],
};
/** May agents improve MnM itself. */
export const CONTRIBUTE: ReadonlyArray<{ name: string; value: Contribute }> = [
  { name: "Off", value: "off" },
  { name: "Ask me", value: "ask" },
  { name: "Auto", value: "auto" },
];
export const CONTRIBUTE_INFO: Info = {
  text: "Agents can report problems with MnM, fix them in a copy of MnM, and now and then make MnM itself better from the numbers of your last jobs. What is sent: a few sentences about MnM, the versions of MnM and Node, your kind of computer, and the change to MnM's own code. It goes to MnM's page on GitHub, where everybody can read it, under your own GitHub name. A check keeps the names, files and code of your projects out. A fix uses some of your AI limits. Sending needs GitHub's own tool, gh, installed and signed in.",
  choices: [
    ["Off", "Nothing is sent. Problems are only noted on this computer."],
    ["Ask me", "You read the finished text and change first. It is sent when you say yes."],
    ["Auto", "Sent by itself, at most two a day. When MnM isn't sure that nothing private is in it, it waits for you."],
  ],
};
export const SHARE_INFO: Info = {
  text: "Puts what MnM learned about this project, also earlier, in the folder mnm-notes. It travels with your normal commits, to your other computers and to the people you work with. Everyone who can open the repo can read it, so think twice in a public one.",
  choices: [
    ["Shared", "Your goals and answers, what was decided, what failed and what is still open. Keys and folders of your computer are taken out."],
    ["Others", "Notes that others shared are always read. MnM treats them as unchecked."],
  ],
};

export const sameEffort = (a: Effort, b: Effort) =>
  a.council === b.council &&
  a.manager === b.manager &&
  a.worker.easy === b.worker.easy &&
  a.worker.medium === b.worker.medium &&
  a.worker.hard === b.worker.hard;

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

/** Sets options for the next run, and drops those that are undefined. */
export function change(old: RunOptions, next: RunOptions): RunOptions {
  return Object.fromEntries(Object.entries({ ...old, ...next }).filter(([, v]) => v !== undefined));
}

/** What is different about the next run, in a few words. What a Plan job never does isn't counted there. */
export function changesLabel({ mode: _shown, ...all }: RunOptions, mode: Mode): string {
  const idle = mode === "plan" ? PARTS.filter((p) => p.onlyBuild).flatMap((p) => Object.keys(p.set(true))) : [];
  const o: RunOptions = Object.fromEntries(Object.entries(all).filter(([k]) => !idle.includes(k)));
  const level = o.effort && LEVELS[levelOf(o.effort)]?.name;
  const off = PARTS.filter((p) => p.get(o) === false).length;
  const said = [
    o.only ? `${o.only.length} ${o.only.length === 1 ? "model" : "models"}` : null,
    level && `${level} reasoning`,
    o.size ? SIZES.find((s) => s.size === o.size)?.name : null,
    off ? `${off} off` : null,
  ].filter(Boolean);
  return said.length ? said.join(", ") : Object.keys(o).length ? "Custom" : "Usual settings";
}
