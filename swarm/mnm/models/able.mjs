// Before a run starts: is there an AI for every role it needs? If not, which role lacks one, and what the user can do about it.
import { isAuto } from "../basics/config.mjs";
import { kindOf, rank } from "./router.mjs";

const NAME = { council: "the council", reviewer: "the Checker", manager: "the strong workers", worker: "the workers", wildcard: "the Wildcard" };

/** The roles this run can't do without. `first` ones start at once; for the others a run waits by itself when a limit is in the way. */
function needed(config) {
  const plan = config.mode === "plan", small = config.size === "small";
  const first = config.ask || config.size === "auto" || isAuto(config) || (plan ? config.council.debate && !small : !small || config.harshTests);
  return [
    { role: "council", first: true },
    ...(first ? [{ role: "manager", first: true }] : []),
    ...(plan || config.review ? [{ role: "reviewer" }] : []),
    ...(plan ? [] : [{ role: "worker" }]),
    // With nobody picked it is one of the council, and that is looked at already.
    ...(config.wildcard !== false && !config.straight && config.roles.wildcard?.length ? [{ role: "wildcard" }] : []),
  ];
}

/** What to tell the user, or null when the run can start. `models` can work now, `all` adds those of providers at their limit. */
export function lacking({ config, models, all }) {
  const byHand = config.only?.length > 0;
  for (const { role, first } of needed(config)) {
    if (rank({ role, config, models }).length) continue;
    const allowed = rank({ role, config, models: all.map((m) => ({ ...m, quota: null })) }).length > 0;
    const asleep = allowed && rank({ role, config, models: all.filter((m) => m.local) })[0];
    if (asleep) return `${asleep.name ?? asleep.model} on your computer is switched off, and nobody else may do the work of ${NAME[role]}. Start it, or choose others in Settings, under Models per role.`;
    if (!allowed) {
      return byHand ? "None of the AIs picked for this job can be used. Pick others in Settings, under Next run only."
        : `No AI for ${NAME[role]} is switched on. Switch one on in Settings, or choose others under Models per role.`;
    }
    if (!first) continue;
    // Those picked by hand are used until nothing is left, so the floor isn't what stops them.
    return byHand ? "The AIs picked for this job have used up their limit. Pick others in Settings, under Next run only, or wait until the limit resets."
      : `No AI for ${NAME[role]} has enough of its limit left (it needs ${config.quotaFloor[kindOf(role)]}%). Switch on another one in Settings, or wait until the limit resets.`;
  }
  return null;
}
