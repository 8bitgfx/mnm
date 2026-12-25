// The library of mods, under the user's own: what is there, one click to get it, and what it runs for who opens it.
import { ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { api, ApiError } from "./api";
import { Fold } from "./Fold";
import { tidyLibrary } from "./modlist";
import { Brings, Commands, ModIcon, Needs, useChange, Wrong } from "./ModParts";
import { useInspectorUi } from "./store";
import type { LibraryMod, Mod, ModShelf } from "./types";

const HAVE = { yes: "You have it", other: "You have another mod with this name", no: "", older: "" };

/** `start`: open from the first moment, because there is nothing else to see. */
export function ModLibrary({ mods, start }: { mods: ReadonlyArray<Mod>; start: boolean }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [shelf, setShelf] = useState<ModShelf | null>(null);
  const [state, setState] = useState<"looking" | "there" | "unreached" | "old">("looking");
  const asked = useRef(0);
  const look = async (fresh = false) => {
    const n = ++asked.current;
    setState((s) => (s === "old" ? s : "looking"));
    try {
      const found = tidyLibrary(await api.modLibrary(base, fresh));
      if (n !== asked.current) return;
      setShelf(found);
      setState("there");
    } catch (e) {
      // An MnM from before the library has nothing to show here.
      if (n === asked.current) setState(e instanceof ApiError && e.status === 404 ? "old" : "unreached");
    }
  };
  const mine = mods.map((m) => `${m.id} ${m.version} ${m.state} ${m.from}`).join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- which of them the user has changes with the user's own mods
  useEffect(() => {
    void look();
    return () => void asked.current++;
  }, [mine]);
  if (state === "old") return null;
  const looking = state === "looking", why = state === "unreached" ? "The library can't be reached right now." : shelf?.why;
  const newer = shelf?.mods.filter((m) => m.have === "older").length ?? 0;
  return (
    <Fold name="Official library" start={start} count={newer ? `${newer} ${newer === 1 ? "update" : "updates"}` : shelf?.mods.length ? String(shelf.mods.length) : ""}>
      {() => (
        <>
      {shelf?.mods.length ? (
        <div className="m-list">
          {shelf.mods.map((m) => (
            <Entry key={m.id} mod={m} onStale={() => void look()} />
          ))}
        </div>
      ) : null}
      <p role="status" className="m-note">
        {why && !looking ? why : shelf?.mods.length ? "Read and approved for MnM. Open one to see what it runs." : looking ? "Looking at the library." : "The library is empty."}
      </p>
      {looking && !shelf ? null : (
        <button type="button" className="m-link tight" disabled={looking} onClick={() => void look(true)}>
          {looking ? "Looking" : why ? "Try again" : "Look for new ones"}
        </button>
      )}
        </>
      )}
    </Fold>
  );
}

function Entry({ mod, onStale }: { mod: LibraryMod; onStale: () => void }) {
  const [open, setOpen] = useState(false);
  const { busy, error, change } = useChange();
  const word = mod.have === "older" ? "Update" : "Get";
  const get = async () => {
    // Refused may mean that it is a newer one by now, so show that one.
    if (!(await change("get", (b) => api.modGet(b, mod.id, mod.hash)))) onStale();
  };
  return (
    <div className="m-mod-entry">
      <div className="m-row m-mod-row">
        <button type="button" className="grow" aria-expanded={open} aria-label={`What ${mod.name} runs`} onClick={() => setOpen(!open)}>
          <ModIcon mod={mod} />
          <span className="grow">
            <span className={open ? "m-mod-whole" : "m-clamp m-two"}>{mod.name}</span>
            {mod.about ? (
              <small>
                <span className={open ? "m-mod-whole" : "m-clamp m-two"}>{mod.about}</span>
              </small>
            ) : null}
            {HAVE[mod.have] ? <small className="m-mod-have">{HAVE[mod.have]}</small> : null}
          </span>
          <ChevronRightIcon className="chev" />
        </button>
        {HAVE[mod.have] || !mod.hash ? null : (
          <button type="button" className="m-done m-mod-get" aria-label={`${word} ${mod.name}`} disabled={!!busy} onClick={() => void get()}>
            {busy ? "Getting" : word}
          </button>
        )}
      </div>
      {open ? (
        <div className="m-mod-inside">
          <p className="m-mod-label">{mod.runs.length ? "It runs on this computer" : "It runs no commands."}</p>
          {mod.runs.length ? <Commands runs={mod.runs} /> : null}
          <Needs needs={mod.needs} />
          <Brings {...mod} />
          {mod.version ? <p className="m-sub">{`Version ${mod.version}`}</p> : null}
        </div>
      ) : null}
      <Wrong text={error} />
    </div>
  );
}
