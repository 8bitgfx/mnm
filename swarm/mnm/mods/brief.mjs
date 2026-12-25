// What MnM's own agents hear about the mods that are on: a line for each.
import { oneLine } from "./command.mjs";
import { list } from "./store.mjs";

const RANK = { bad: 0, warn: 1, ok: 2 };
/** At most 6 lines, those with trouble first, or "". What a mod reports is data from a script. */
export function modsNow() {
  try {
    return list().filter((m) => m.state === "on").sort((a, b) => (RANK[a.status?.level] ?? 3) - (RANK[b.status?.level] ?? 3)).slice(0, 6)
      .map((m) => `- ${oneLine(m.name, 60)}: ${oneLine(m.about, 120)}${m.status ? ` Last report (${m.status.at.slice(0, 16).replace("T", " ")} UTC), ${m.status.level}: "${m.status.text}"` : ""}`).join("\n");
  } catch { return ""; }
}
