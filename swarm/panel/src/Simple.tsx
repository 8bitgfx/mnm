// The outcome in plain words. Written by the Explainer at the end of a run, or when you ask for it.
import { useState } from "react";

import { api } from "./api";
import { Segment } from "./Choices";
import { withLead } from "./lead";
import type { RunState } from "./reducer";
import { useSave } from "./save";
import { useInspectorData, useInspectorUi } from "./store";
import type { SwarmConfig } from "./types";
import { Long } from "./ui";

const VIEWS = [
  { name: "Simple", value: true },
  { name: "Full", value: false },
];

/** Simple or full, for every result from now on. */
export function View({ config }: { config: SwarmConfig }) {
  const { save } = useSave(config);
  return (
    <div className="m-view">
      <Segment label="How to say it" choices={VIEWS} at={config.simple === false ? 1 : 0} onPick={(simple) => save({ simple })} />
    </div>
  );
}

export const useSimple = () => useInspectorData((s) => s.config?.simple !== false);

/** `short` is shown until there is a simple version. */
export function Simple({ run, runId, short }: { run: RunState; runId: string; short: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [asked, setAsked] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const s = run.simple;
  // It failed since the tap, or the tap itself didn't get through.
  const waiting = asked !== null && run.simpleTries === asked && !error;
  const ask = async () => {
    setAsked(run.simpleTries);
    setError(null);
    try {
      await api.explain(base, runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    }
  };
  if (s) {
    const answer = withLead(s.answer, s.askedStatus ?? run.end?.answer?.askedStatus ?? run.end?.askedStatus, s.bestLead ?? run.end?.answer?.bestLead ?? run.end?.bestLead, short);
    return (
      <section className="m-card m-rise" aria-label="In plain words">
        <p className="m-q">{answer}</p>
        <ul className="m-why">
          {s.why.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
        {s.next ? (
          <p className="m-first">
            <small>Do this first</small>
            {s.next}
          </p>
        ) : null}
        {s.sure ? (
          <p className="m-first">
            <small>How sure</small>
            {s.sure}
          </p>
        ) : null}
      </section>
    );
  }
  return (
    <section className="m-card m-rise" aria-label="The result">
      <Long className="m-q" lines={4}>{short}</Long>
      <button type="button" className="m-btn main" style={{ marginTop: 14 }} disabled={waiting} onClick={() => void ask()}>
        {waiting ? "Writing it in plain words…" : "Explain it simply"}
      </button>
      {error || (!waiting && run.simpleTries) ? (
        <p role="alert" className="m-err">
          {error ?? "No AI could do it just now. Try again in a bit."}
        </p>
      ) : (
        <p className="m-note">A small AI writes it. Takes under a minute.</p>
      )}
    </section>
  );
}
