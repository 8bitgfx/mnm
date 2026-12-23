// The panel's first-run screen: what is still to set up. Only looks, changes nothing.
import fs from "node:fs";
import { configFile } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { statuses } from "../models/providers.mjs";
import { runsDir } from "../run/runs.mjs";
import { hasKey } from "../models/scores.mjs";
import { workflowsOn } from "../basics/t3.mjs";

const tryIt = (f, otherwise) => { try { return f(); } catch { return otherwise; } };

export function firstRun() {
  const mine = readJson(configFile());
  return {
    /** Nobody has used or set up MnM here yet. */
    fresh: !mine && !tryIt(() => fs.readdirSync(runsDir()).some((f) => f.endsWith(".jsonl")), false),
    /** The settings the user has picked, such as "mode" or "roles.reviewer". The rest are only our defaults. */
    set: Object.entries(mine ?? {}).flatMap(([k, v]) => [k, ...(k === "roles" && v ? Object.keys(v).map((r) => `roles.${r}`) : [])]),
    workflows: workflowsOn(),
    /** AIs that T3 Code may not read the limits of until the user says so. */
    usage: tryIt(() => statuses().filter((p) => p.enabled && p.usageLimits?.needsUsageAccess).map((p) => p.displayName ?? p.name ?? p.instanceId), []),
    scoresKey: hasKey("AA_API_KEY"),
  };
}
