import { PlusIcon } from "lucide-react";

import { showRun } from "./live";
import { AT_ONCE, NEW_JOB, useActiveRunId, useInspectorData, useInspectorUi } from "./store";

/** Switches between jobs that run side by side. Hidden while there is nothing to switch to. */
export function Jobs() {
  const shown = useActiveRunId();
  const adding = useInspectorUi((s) => s.selectedRun === NEW_JOB);
  const going = useInspectorData((s) => s.runs).filter((r) => !r.endedAt);
  if (going.length + (adding ? 1 : 0) < 2) return null;
  return (
    <div className="m-jobs" role="group" aria-label="Jobs">
      {going.map((r) => (
        <button key={r.id} type="button" aria-pressed={r.id === shown} title={r.goal ?? undefined} onClick={() => showRun(r.id)}>
          <span className="m-one">{r.goal || "Untitled"}</span>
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
