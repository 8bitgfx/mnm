import { CheckIcon, PlusIcon, XIcon } from "lucide-react";

import { showRun } from "./live";
import { AT_ONCE, NEW_JOB, useActiveRunId, useInspectorData, useInspectorUi } from "./store";

/** A job that ends while you look at another one stays in the row, so you see that it did. */
const OPENED = Date.now();

const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

/** Switches what is on screen; every job goes on meanwhile. Hidden while there is nothing to switch to. From an old job, the newest is the way back. */
export function Jobs() {
  const shown = useActiveRunId();
  const adding = useInspectorUi((s) => s.selectedRun === NEW_JOB);
  const runs = useInspectorData((s) => s.runs);
  const going = runs.filter((r) => !r.endedAt);
  const here = runs.filter((r, i) => !r.endedAt || r.id === shown || i === 0 || Date.parse(r.endedAt) > OPENED).slice(0, 8);
  if (here.length + (adding && going.length ? 1 : 0) < 2) return null;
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
      {adding || going.length < AT_ONCE ? (
        <button type="button" className="add" aria-label="New job" title="New job" aria-pressed={adding} onClick={() => showRun(NEW_JOB)}>
          <PlusIcon aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
