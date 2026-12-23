// Who takes part in a run, as far as the settings tell at its start, and who drops out once the job is sized. The panel seats them from the start.
import { isAuto } from "../basics/config.mjs";

/**
 * The roles that come to a run with these settings, in the order they start. Builders and the helpers who run experiments aren't here:
 * the plan and the Lead name those. Neither is the Judge, who only comes when something fails.
 */
export function expected(config) {
  const plan = config.mode === "plan", debate = config.council?.debate !== false, { size } = config, small = size === "small";
  const checker = plan || config.harshTests || config.review ? ["Checker"] : [];
  if (!plan && config.straight) return ["Lead", ...checker];
  const team = [
    // He questions the team: the Lead's draft, and the Judge or the Checker when repairs go in circles. The user's questions come from the Lead, vetted.
    ...(debate ? ["Questioner"] : []),
    ...(small && !isAuto(config) ? [] : ["Dispatcher"]),
    "Lead",
    ...(config.wildcard === false ? [] : ["Wildcard"]),
    ...(plan && !debate ? [] : ["Helper"]),
    "Librarian",
    ...checker,
  ];
  return size && size !== "auto" ? team.filter((who) => !notComing(config, { size, search: !small }).includes(who)) : team;
}

/** Who of `expected` won't come after all, once the job has a size and it is known whether anything is worth looking up. */
export function notComing(config, { size, search }) {
  if (size !== "small") return search ? [] : ["Helper"];
  return ["Helper", "Librarian", ...(config.mode === "plan" ? [] : ["Wildcard"])];
}
