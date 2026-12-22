// Who takes part in a run, as far as the settings tell at its start, and who drops out once the job is sized. The panel seats them from the start.
import { isAuto } from "./config.mjs";

/**
 * The roles that come to a run with these settings, in the order they start. Builders, managers and helpers aren't here:
 * the plan names those. The Judge isn't either: he comes only when a check fails.
 */
export function expected(config) {
  const plan = config.mode === "plan", debate = config.council?.debate !== false, { size } = config, small = size === "small";
  if (!plan && config.straight) return ["Lead", ...(config.harshTests ? ["Harsh test writer"] : []), ...(config.review ? ["Reviewer"] : [])];
  const team = [
    // He questions only the team: the Lead's draft. The user's questions come from the Lead, vetted.
    ...(debate ? ["Questioner", ...(plan ? ["Aristotle"] : [])] : []),
    ...(small && !isAuto(config) ? [] : ["Dispatcher"]),
    "Lead",
    ...(config.wildcard === false ? [] : ["Wildcard"]),
    ...(plan && !debate ? [] : ["Scout"]),
    "Librarian",
    ...(plan ? ["Referee"] : [...(config.harshTests ? ["Harsh test writer"] : []), ...(config.review ? ["Reviewer", "Referee"] : [])]),
  ];
  return size && size !== "auto" ? team.filter((who) => !notComing(config, { size, search: !small }).includes(who)) : team;
}

/** Who of `expected` won't come after all, once the job has a size and it is known whether anything is worth looking up. */
export function notComing(config, { size, search }) {
  const plan = config.mode === "plan";
  // One reviewer reads a build once, for bugs and for what was promised. Only a large one gets a second pair of eyes.
  if (size !== "small") return [...(search ? [] : ["Scout"]), ...(!plan && size !== "large" ? ["Referee"] : [])];
  return ["Scout", "Librarian", ...(plan ? [] : [...(config.harshTests && config.review && !config.smallTests ? ["Harsh test writer"] : []), "Referee"])];
}
