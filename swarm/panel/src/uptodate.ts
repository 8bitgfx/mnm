// What Settings says about the installed version, and what its button does. Pure.
import type { UpdateState } from "./types";

export interface VersionLine {
  readonly text: string;
  /** A command to run when only that helps. */
  readonly fix?: string;
  readonly button: "Check now" | "Update now" | null;
}

const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** `asked`: the user just looked, so also say why there is nothing to install. */
export function versionLine(s: UpdateState, asked = false): VersionLine {
  if (!s.commit) return { text: "Installed: unknown. Nobody wrote down which version this is. To fix that, run this once in a terminal:", ...(s.fix && { fix: s.fix }), button: null };
  const have = `Installed: ${s.version ? `${s.version} (${s.commit.slice(0, 7)})` : s.commit.slice(0, 7)}${s.installedAt ? `, ${day(s.installedAt)}` : ""}.`;
  if (s.installing) return { text: `${have} Installing the new version. This can take some minutes.`, button: null };
  if (!s.clean) return { text: `${have} It came from a folder with changes of its own, so it is never updated.`, button: null };
  if (s.newer) return { text: `${have} A new version is available${s.failed ? ", but it didn't install last time" : ""}.`, button: "Update now" };
  if (s.current) return { text: `${have} Up to date.`, button: "Check now" };
  return { text: asked && s.why ? `${have} ${s.why}` : have, button: "Check now" };
}
