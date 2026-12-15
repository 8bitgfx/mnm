// What can be chosen in Settings, for every run and for the next one, and what a tap does to the saved lists. No components here.
import type { RunOptions, SwarmConfig } from "./types";

type Part = {
  name: string;
  about: string;
  /** Small jobs leave this out, whatever the switch says. */
  notSmall?: boolean;
  get: (c: RunOptions | SwarmConfig) => boolean | undefined;
  set: (on: boolean) => RunOptions;
};
/** What the team does. */
export const PARTS: ReadonlyArray<Part> = [
  { name: "Ask me questions", about: "Off: the team decides", get: (c) => c.ask, set: (ask) => ({ ask }) },
  { name: "Debate the plan", about: "Finds holes before work starts", notSmall: true, get: (c) => c.council?.debate, set: (debate) => ({ council: { debate } }) },
  { name: "Hidden tests", about: "Catch work that only looks done", get: (c) => c.harshTests, set: (harshTests) => ({ harshTests }) },
  { name: "Managers check the work", about: "With one round of fixes", notSmall: true, get: (c) => c.laneReview, set: (laneReview) => ({ laneReview }) },
  { name: "Beat the score", about: "Only for goals with a number", get: (c) => c.improve, set: (improve) => ({ improve }) },
  { name: "Final review", about: "Fresh eyes look for mistakes", get: (c) => c.review, set: (review) => ({ review }) },
];

// One choice instead of five reasoning settings.
type Effort = SwarmConfig["effort"];
export const POWER: ReadonlyArray<{ name: string; about: string; effort: Effort }> = [
  { name: "Fast", about: "Quickest, uses the least", effort: { council: "medium", manager: "low", worker: { easy: "low", medium: "low", hard: "medium" } } },
  { name: "Balanced", about: "Good for most work", effort: { council: "high", manager: "medium", worker: { easy: "low", medium: "medium", hard: "high" } } },
  { name: "Best", about: "Smartest, but slowest and uses the most", effort: { council: "max", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } } },
];
/** How much team a job gets. */
export const SIZES: ReadonlyArray<{ name: string; about: string; size: RunOptions["size"] }> = [
  { name: "Auto", about: "MnM decides", size: undefined },
  { name: "Small", about: "Often one builder, one review", size: "small" },
  { name: "Normal", about: "Managers, builders, two reviews", size: "normal" },
  { name: "Big", about: "Split between more managers", size: "large" },
];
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
): string[] {
  if (!list.some((p) => matches(p, model))) return [...list, model];
  const next = list.flatMap((p) => {
    const hits = models.filter((m) => matches(p, m));
    return hits.includes(model) ? hits.filter((m) => m !== model) : [p];
  });
  return [...new Set(next)];
}

export const providerOf = (m: { id: string; provider?: string }) => m.provider ?? m.id.split(":")[0] ?? "";

/** Sets options for the next run, and drops those that are undefined. */
export function change(old: RunOptions, next: RunOptions): RunOptions {
  return Object.fromEntries(Object.entries({ ...old, ...next }).filter(([, v]) => v !== undefined));
}

/** What is different about the next run, in a few words. */
export function changesLabel(o: RunOptions): string {
  const power = o.effort && POWER.find((p) => o.effort && sameEffort(o.effort, p.effort))?.name;
  const off = PARTS.filter((p) => p.get(o) === false).length;
  const said = [
    o.only ? `${o.only.length} ${o.only.length === 1 ? "AI" : "AIs"}` : null,
    power,
    o.size ? SIZES.find((s) => s.size === o.size)?.name : null,
    off ? `${off} off` : null,
  ].filter(Boolean);
  return said.length ? said.join(", ") : Object.keys(o).length ? "Custom" : "Usual settings";
}
