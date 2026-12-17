import { CheckIcon, XIcon } from "lucide-react";

import { showRun } from "./live";
import { useActiveRunId, useInspectorData } from "./store";

/** A job that ends while you look at another one stays in the row, so you see that it did. */
const OPENED = Date.now();

const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

/** Switches what is on screen; every job goes on meanwhile. Hidden while there is nothing to switch to. From an old job, the newest is the way back. */
export function Jobs() {
  const shown = useActiveRunId();
  const runs = useInspectorData((s) => s.runs);
  const here = runs.filter((r, i) => !r.endedAt || r.id === shown || i === 0 || Date.parse(r.endedAt) > OPENED).slice(0, 8);
  if (here.length < 2) return null;
  return (
    <div className="m-jobs" role="group" aria-label="Jobs">
      <div>
      {here.map((r) => (
        <button key={r.id} type="button" aria-pressed={r.id === shown} title={r.goal ?? undefined} ref={r.id === shown ? inSight : undefined} onClick={() => showRun(r.id)}>
          <span className="m-one">{r.goal || "Untitled"}</span>
          {!r.endedAt ? null : r.ok ? <CheckIcon aria-label="Finished" /> : <XIcon aria-label="Ended, not all went well" />}
          {r.waiting && r.id !== shown ? <i aria-label="Has a question for you" /> : null}
        </button>
      ))}
      </div>
    </div>
  );
}
