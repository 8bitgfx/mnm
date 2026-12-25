// What the list of mods and the library share: making one change at a time, what went wrong, and what a mod runs and brings.
import { useState } from "react";

import { whyNot } from "./failed";
import { changeMods } from "./live";
import { plainCommand } from "./modlist";
import { intoView } from "./ui";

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
  return { busy, error, change };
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

/** Whether MnM's own library vouches for it. */
export const Vouched = ({ official }: { official: boolean }) => (
  <p className={official ? "m-sub" : "m-err"}>{official ? "From MnM's official library: read and approved." : "Not from MnM's official library: nobody checked it for you. Install it only if you trust where it comes from."}</p>
);

export function Brings({ panel, skill }: { panel: boolean; skill: boolean }) {
  const brings = [panel && "a screen", skill && "a skill for your agents"].filter(Boolean).join(" and ");
  return brings ? <p className="m-sub">{`It brings ${brings}.`}</p> : null;
}
