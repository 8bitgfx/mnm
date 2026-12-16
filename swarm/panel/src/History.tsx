// Jobs from before, to open again: in Settings, and folded under a result.
import { CheckIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Fold } from "./Fold";
import { folderName } from "./host";
import { showRun } from "./live";
import { when } from "./plain";
import { useInspectorData } from "./store";
import type { RunSummary } from "./types";

const FIRST = 8;

function Row({ r, newest, onPick }: { r: RunSummary; newest: boolean; onPick: () => void }) {
  const [color, label] = !r.endedAt ? ["var(--m-plan)", "Going on"] : r.ok ? ["var(--m-green)", "Finished"] : ["var(--m-orange)", "Not finished, or with problems"];
  return (
    <button
      type="button"
      className="m-row"
      title={r.goal ?? undefined}
      onClick={() => {
        // The newest isn't pinned, so the next job comes on screen by itself.
        showRun(newest ? null : r.id);
        onPick();
      }}
    >
      <span className="m-badge flat" style={{ background: color }} role="img" aria-label={label}>
        {!r.endedAt ? null : r.ok ? <CheckIcon /> : <XIcon />}
      </span>
      <span className="grow">
        <span className="m-one">{r.goal || "Untitled"}</span>
        <small className="m-one">{[when(r.startedAt), r.project ? folderName(r.project) : ""].filter(Boolean).join(", ")}</small>
      </span>
      <ChevronRightIcon className="chev" />
    </button>
  );
}

export function History({ except = null, onPick = () => {} }: { except?: string | null; onPick?: () => void }) {
  const runs = useInspectorData((s) => s.runs);
  const [all, setAll] = useState(false);
  const here = runs.filter((r) => r.id !== except);
  return (
    <>
      <div className="m-list">
        {(all ? here : here.slice(0, FIRST)).map((r) => (
          <Row key={r.id} r={r} newest={r === runs[0]} onPick={onPick} />
        ))}
      </div>
      {here.length > FIRST ? (
        <button type="button" className="m-link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${here.length - FIRST} more`}
        </button>
      ) : null}
    </>
  );
}

/** Closed, at the end of what is on screen. */
export function Earlier({ shown }: { shown: string | null }) {
  const n = useInspectorData((s) => s.runs.filter((r) => r.id !== shown).length);
  if (!n) return null;
  return (
    <div className="m-earlier">
      <Fold name="Earlier jobs" count={String(n)}>
        {() => <History except={shown} />}
      </Fold>
    </div>
  );
}
