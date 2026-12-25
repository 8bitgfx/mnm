// An agent asks for a mod. One from the official library folds what it runs away; any other shows it, with where it comes from, before there is a button.
import { PuzzleIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { Asking, type Placed } from "./Asking";
import { Brings, Commands, Lacks, Needs, useChange, Vouched, Wrong } from "./ModParts";
import { plainCommand } from "./modlist";
import type { Mod } from "./types";

export function ModPopup({ mod, ...placed }: { mod: Mod } & Placed) {
  const { busy, error, change } = useChange();
  const [open, setOpen] = useState(!mod.official);
  const { runs, hash, from, needs } = mod.update ?? mod, ask = mod.ask!;
  return (
    <Asking {...placed} icon={<PuzzleIcon />} title={`${mod.update ? "Update" : "Install"} ${mod.name}?`} why={ask.why} by={mod.official ? `${ask.by} · official mod` : ask.by}>
      {open ? (
        <div className="m-asking-more">
          <Vouched official={mod.official} />
          {mod.about ? <p className="m-sub">{mod.about}</p> : null}
          {mod.official ? null : <p className="m-mod-from">{plainCommand(from) || "Nobody said where it comes from."}</p>}
          <p className="m-mod-label">{runs.length ? "It runs on this computer" : "It runs no commands."}</p>
          {runs.length ? <Commands runs={runs} /> : null}
          <Needs needs={needs} />
          <Brings {...mod} />
        </div>
      ) : null}
      {open ? null : <Lacks needs={needs} />}
      <div className="m-asking-row">
        <button type="button" className="m-small main" disabled={!!busy || !hash} onClick={() => void change("install", (b) => api.modInstall(b, mod.id, hash))}>
          {busy === "install" ? "One moment" : mod.update ? "Update" : "Install"}
        </button>
        <button type="button" className="m-small" disabled={!!busy} onClick={() => void change("no", (b) => api.modNo(b, mod.id))}>
          No
        </button>
        {mod.official ? (
          <button type="button" className="m-small plain" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Less" : "What it runs"}
          </button>
        ) : null}
      </div>
      <Wrong text={error} />
    </Asking>
  );
}
