import { CheckIcon, PlusIcon } from "lucide-react";

import { showRun } from "./live";
import { AT_ONCE, NEW_JOB, useActiveRunId, useInspectorData, useInspectorUi } from "./store";

/** A job that ends while you look at another one stays in the row, so you see that it did. */
const OPENED = Date.now();

/** Switches what is on screen; every job goes on meanwhile. Hidden while there is nothing to switch to. */
export function Jobs() {
  const shown = useActiveRunId();
  const adding = useInspectorUi((s) => s.selectedRun === NEW_JOB);
  const runs = useInspectorData((s) => s.runs);
  const going = runs.filter((r) => !r.endedAt);
  const here = runs.filter((r) => !r.endedAt || r.id === shown || Date.parse(r.endedAt) > OPENED).slice(0, 8);
  if (!going.length || here.length + (adding ? 1 : 0) < 2) return null;
  return (
    <div className="m-jobs" role="group" aria-label="Jobs">
      {here.map((r) => (
        <button key={r.id} type="button" aria-pressed={r.id === shown} title={r.goal ?? undefined} onClick={() => showRun(r.id)}>
          <span className="m-one">{r.goal || "Untitled"}</span>
          {r.endedAt ? <CheckIcon aria-label="Ended" /> : null}
          {r.waiting && r.id !== shown ? <i aria-label="Has a question for you" /> : null}
        </button>
      ))}
      {adding || going.length < AT_ONCE ? (
        <button type="button" className="add" aria-label="New job" title="New job" aria-pressed={adding} onClick={() => showRun(NEW_JOB)}>
          <PlusIcon aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
