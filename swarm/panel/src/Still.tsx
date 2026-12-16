// Says why a run stands still and when it goes on. A paused one can be set going right away.
import { useState } from "react";

import { api } from "./api";
import { useInspectorUi } from "./store";
import type { WaitEvent } from "./types";

export function Still({ still, runId }: { still: WaitEvent; runId: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const go = async () => {
    setState("busy");
    setState(await api.resume(base, runId).then(() => "" as const, () => "failed" as const));
  };
  return (
    <section className="m-card" role="status" style={{ marginBottom: 12 }}>
      <p>{still.plain || "It stands still for now."}</p>
      {still.why === "limit" ? null : (
        <button type="button" className="m-done" style={{ marginTop: 10 }} disabled={state === "busy"} onClick={() => void go()}>
          {state === "busy" ? "One moment…" : "Try now"}
        </button>
      )}
      {state === "failed" ? (
        <p role="alert" className="m-err">
          It didn't go on. Try again later.
        </p>
      ) : null}
    </section>
  );
}
