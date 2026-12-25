// What the list of mods and the library share: making one change at a time, what went wrong, and what a mod runs and brings.
import { useState } from "react";

import { whyNot } from "./failed";
import { changeMods } from "./live";
import { missing, plainCommand } from "./modlist";
import type { ModNeed } from "./types";
import { intoView } from "./ui";

/** Its own icon, or its first letter. As a picture, so nothing in it can run. */
export const ModIcon = ({ mod }: { mod: { readonly name: string; readonly icon?: string } }) =>
  mod.icon ? <img className="m-mod-icon" src={`data:image/svg+xml,${encodeURIComponent(mod.icon)}`} alt="" /> : <span className="m-mod-icon" aria-hidden>{[...mod.name][0]?.toUpperCase()}</span>;

/** One change at a time, and what went wrong with the last one. */
export function useChange() {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  /** `name` is what is busy. The answer, or null when it failed. */
  const change = async <T extends { mods: unknown }>(name: string, ask: (base: string) => Promise<T>): Promise<T | null> => {
    if (busy) return null;
    setBusy(name);
    setError("");
    try {
      return await changeMods(ask);
    } catch (e) {
      setError(whyNot(e));
      return null;
    } finally {
      setBusy("");
    }
  };
  return { busy, error, change, clear: () => setError("") };
}

export const Wrong = ({ text }: { text: string }) =>
  text ? (
    <p key={text} role="alert" className="m-err" ref={intoView}>
      {text}
    </p>
  ) : null;

export function Commands({ runs }: { runs: ReadonlyArray<string> }) {
  return (
    <ul className="m-mod-runs">
      {runs.map((r, i) => (
        <li key={i}>
          <code>{plainCommand(r)}</code>
        </li>
      ))}
    </ul>
  );
}

const NEED = { key: "Your key", cli: "The command", mcp: "The MCP server" };

/** Everything it needs, what for, whether it is there, and how to get what isn't. */
export function Needs({ needs, onAdd }: { needs: ReadonlyArray<ModNeed>; onAdd?: (() => void) | undefined }) {
  return needs.length ? (
    <>
      <p className="m-mod-label">It needs</p>
      <ul className="m-mod-needs">
        {needs.map((n) => (
          <li key={`${n.kind} ${n.name}`}>
            <p>
              {NEED[n.kind]} <b>{n.name}</b> <span data-tone={n.have ? "ok" : n.optional ? "off" : "warn"}>{n.have ? "There" : n.optional ? "Optional" : "Missing"}</span>
            </p>
            {n.why ? <p className="m-sub">{n.why}</p> : null}
            {!n.have && n.install ? <Commands runs={[n.install]} /> : null}
            {!n.have && n.url ? (
              <a href={n.url} target="_blank" rel="noreferrer">
                {n.kind === "key" ? "Where to get it" : "How to install it"}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      {onAdd && missing(needs).some((n) => n.kind === "key") ? (
        <button type="button" className="m-small main" onClick={onAdd}>
          Add the key
        </button>
      ) : null}
    </>
  ) : null;
}

/** The same in one line, for a small card: only what is missing. */
export function Lacks({ needs }: { needs: ReadonlyArray<ModNeed> }) {
  const none = missing(needs), keys = none.filter((n) => n.kind === "key").map((n) => n.name), rest = none.filter((n) => n.kind !== "key").map((n) => `${NEED[n.kind].toLowerCase()} ${n.name}`);
  return (
    <>
      {keys.length ? <p className="m-asking-need">{`Needs your ${keys.join(" and ")}. You're asked for it next.`}</p> : null}
      {rest.length ? <p className="m-asking-need">{`Needs ${rest.join(" and ")}, which you don't have yet.`}</p> : null}
    </>
  );
}

/** Whether MnM's own library vouches for it. */
export const Vouched = ({ official }: { official: boolean }) => (
  <p className={official ? "m-sub" : "m-err"}>{official ? "From MnM's official library: read and approved." : "Not from MnM's official library: nobody checked it for you. Install it only if you trust where it comes from."}</p>
);

export function Brings({ panel, skill, team }: { panel: boolean; skill: boolean; team?: boolean }) {
  const brings = [panel && "a screen", skill && "a skill for your agents"].filter(Boolean).join(" and ");
  return (
    <>
      {brings ? <p className="m-sub">{`It brings ${brings}.`}</p> : null}
      {team ? <p className="m-sub">{JOINS}</p> : null}
    </>
  );
}
/** A professional pack. */
export const JOINS = "It joins MnM's team on jobs about its field, with its own experts, rules and checks.";
