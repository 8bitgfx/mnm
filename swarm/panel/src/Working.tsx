// While a run goes on: who is at work and on what, in one row. It keeps its place and its height, so nothing under it jumps; a tap shows everybody.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { AiLogo } from "./ui";

/** So many logos fit beside the names. */
const FACES = 3;

function One({ o, onPick }: { o: Orb; onPick: (o: Orb) => void }) {
  return (
    <button type="button" className="m-row" onClick={() => onPick(o)} title={modelName(o.model)}>
      <AiLogo model={o.model} size={28} />
      <span className="grow">
        <span className="m-one">{o.name}</span>
        <small className="m-one">{o.state === "retrying" ? standing(o) : o.doing === o.name ? modelName(o.model) : o.doing}</small>
      </span>
    </button>
  );
}

/** `between`: the run goes on, so the row stays while nobody works for a moment. */
export function Working({ orbs, between, onPick }: { orbs: ReadonlyArray<Orb>; between: boolean; onPick: (o: Orb) => void }) {
  const [open, setOpen] = useState(false);
  const busy = orbs.filter((o) => o.name && (o.state === "working" || o.state === "retrying"));
  if (!busy.length && !between) return null;
  return (
    <section className="m-list m-working" aria-label="Working now">
      {busy.length > 1 ? (
        <>
          <button type="button" className="m-row" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="m-stack">
              {busy.slice(0, FACES).map((o) => (
                <AiLogo key={o.key} model={o.model} size={24} />
              ))}
            </span>
            <span className="grow">
              <span className="m-one">{busy.map((o) => o.name).join(", ")}</span>
              <small>Working now</small>
            </span>
            <ChevronRightIcon className="chev" />
          </button>
          {open ? busy.map((o) => <One key={o.key} o={o} onPick={onPick} />) : null}
        </>
      ) : busy[0] ? (
        <One o={busy[0]} onPick={onPick} />
      ) : (
        <p className="m-row m-dim">On to the next step</p>
      )}
    </section>
  );
}
