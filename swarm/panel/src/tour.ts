// The first-run screen's rules: which steps there are, what is already picked, and when it shows. No components here.
import { brandOf } from "./brands";
import { allows, isOff, LEVELS, providerOf, slug } from "./options";
import type { DeepPartial } from "./save";
import type { FirstRun, Mode, ModelInfo, ModelsResponse, SwarmConfig } from "./types";

/** new: never seen. open: on screen. later: skipped halfway. done: went through it. */
export type Tour = "new" | "open" | "later" | "done";
/** First three short screens that say what MnM is, when to use it and how; then the setup. */
const ORDER = ["hello", "when", "how", "t3", "ais", "reviewers", "habits", "tabs", "go"] as const;
export type StepId = (typeof ORDER)[number];
export const INTRO: ReadonlyArray<StepId> = ["hello", "when", "how"];
export const isIntro = (step: StepId | null | undefined) => !!step && INTRO.includes(step);

/** Comes by itself only for somebody new, or to go on after a reload. Never over a run, unless asked for. */
export const showTour = (tour: Tour, fresh: boolean, running: boolean, asked: boolean) =>
  tour === "open" ? asked || !running : tour === "new" && fresh && !running;

/** T3 Code's own switches get a step only while one of them is off. */
export const stepsFor = (t3Needs: boolean): StepId[] => ORDER.filter((s) => s !== "t3" || t3Needs);

/** Where to go on: the step they were at, or the next one that is still there. */
export function placeOf(steps: ReadonlyArray<StepId>, at: StepId | null) {
  const from = at ? ORDER.indexOf(at) : 0;
  return Math.max(0, steps.findIndex((s) => ORDER.indexOf(s) >= from));
}

/** After leaving: a job can start from the last step, and then there is nothing left to come back for. */
export const leave = (tour: Tour, at: StepId | null): Tour => (tour === "done" || tour === "later" ? tour : at === "go" ? "done" : "later");

/** The models that may work with these settings, each once. */
export function usableModels({ models, providers }: ModelsResponse, config: SwarmConfig): ModelInfo[] {
  const off = new Set(providers.filter((p) => (!p.enabled && config.providers[p.id] === undefined) || config.providers[p.id] === false).map((p) => p.id));
  const on = models.filter((m) => !off.has(providerOf(m)) && !isOff(config, m.id) && (config.freeModels || !m.free));
  return [...new Map(on.map((m) => [slug(m.id), m] as const)).values()];
}

/** What we would pick where the user hasn't picked yet. Shown as picked, and saved only when they press Next. */
export function suggest(first: FirstRun): Pick<DeepPartial<SwarmConfig>, "effort"> {
  return first.set.includes("effort") ? {} : { effort: LEVELS[0]!.effort };
}

/** The reviewers as plain model names, best first, the way they are listed now. */
export function reviewersNow(config: SwarmConfig, usable: ReadonlyArray<ModelInfo>): string[] {
  return [...new Set((config.roles.reviewer ?? config.roles.council).flatMap((p) => usable.filter((m) => allows([p], m)).map((m) => slug(m.id))))];
}

/** Whether the user picked the reviewers, each by its plain name. */
export const reviewersPicked = (first: FirstRun, config: SwarmConfig) =>
  first.set.includes("roles.reviewer") && !(config.roles.reviewer ?? []).some((p) => p.includes("*"));

/** The roles that nobody who is on may do. A job that needs one can't start. */
export function emptyRoles(config: SwarmConfig, usable: ReadonlyArray<ModelInfo>): string[] {
  const roles = [["council", config.roles.council], ["Checker", config.roles.reviewer ?? config.roles.council], ["strong workers", config.roles.manager], ["workers", config.roles.worker]] as const;
  return roles.filter(([, list]) => !usable.some((m) => allows(list, m))).map(([name]) => name);
}

/** Two of them for the picture, from different companies when there are. */
export const pair = (models: ReadonlyArray<string>) => {
  const of = (m: string) => brandOf(m)?.id ?? m, other = models.find((m) => of(m) !== of(models[0]!));
  return models.length ? [models[0]!, ...(other ?? models[1] ? [(other ?? models[1])!] : [])] : [];
};

export const companies = (models: ReadonlyArray<string>) => new Set(models.map((m) => brandOf(m)?.id ?? m)).size;

export const EXAMPLES: ReadonlyArray<{ mode: Mode; text: string }> = [
  { mode: "plan", text: "What is the weakest part of this project, and what should I fix first?" },
  { mode: "build", text: "Make a one-page website that shows what this project can do." },
];
