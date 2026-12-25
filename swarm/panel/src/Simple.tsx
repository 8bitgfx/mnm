// The outcome in plain words. Written by the Explainer at the end of a run, or when you ask for it.
import { useState } from "react";

import { api } from "./api";
import { withLead } from "./lead";
import type { RunState } from "./reducer";
import { useSave } from "./save";
import { useInspectorData, useInspectorUi } from "./store";
import type { SwarmConfig } from "./types";

/** Simple or full, for every result from now on: one quiet link to the other one. */
export function View({ config }: { config: SwarmConfig }) {
  const { save } = useSave(config);
  const simple = config.simple !== false;
  return (
    <div className="m-view">
      <button type="button" className="m-link" onClick={() => save({ simple: !simple })}>
        {simple ? "Show full answer" : "Show simple answer"}
      </button>
    </div>
  );
}

export const useSimple = () => useInspectorData((s) => s.config?.simple !== false);

/** Asks for the result in plain words, in the place where the link between the two stands once it is there. */
export function Explain({ run, runId }: { run: RunState; runId: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [asked, setAsked] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const config = useInspectorData((s) => s.config);
  // Nothing is saved before there are settings, so the stand-in is never written.
  const { save } = useSave(config!);
  // It failed since the tap, or the tap itself didn't get through.
  const waiting = asked !== null && run.simpleTries === asked && !error;
  const ask = async () => {
    // Who asks for plain words wants to see them.
    if (config?.simple === false) save({ simple: true });
    setAsked(run.simpleTries);
    setError(null);
    try {
      await api.explain(base, runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    }
  };
  if (run.simple) return null;
  return (
    <>
      <div className="m-view">
        <button type="button" className="m-link" disabled={waiting} onClick={() => void ask()}>
          {waiting ? "Writing it in plain words…" : "Explain it simply"}
        </button>
      </div>
      {error || (!waiting && run.simpleTries) ? (
        <p role="alert" className="m-err">
          {error ?? "No AI could do it just now. Try again in a bit."}
        </p>
      ) : null}
    </>
  );
}

/** The simple version, once there is one. `tested`: the line from the tests stands under it and says how sure it is, so it isn't said twice. */
export function Simple({ run, short, tested = false }: { run: RunState; short: string; tested?: boolean }) {
  const s = run.simple;
  if (!s) return null;
  const answer = withLead(s.answer, s.askedStatus ?? run.end?.answer?.askedStatus ?? run.end?.askedStatus, s.bestLead ?? run.end?.answer?.bestLead ?? run.end?.bestLead, short);
  return (
    <section className="m-card" aria-label="In plain words">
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
      {s.sure && !tested ? (
        <p className="m-first">
          <small>How sure</small>
          {s.sure}
        </p>
      ) : null}
    </section>
  );
}
