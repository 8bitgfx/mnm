// Ends the job on screen, after one more tap.
import { useState } from "react";

import { api } from "./api";
import { Sheet } from "./Sheet";
import { useInspectorUi } from "./store";

export function Stop({ runId, goal, onClose }: { runId: string; goal: string | null; onClose: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const stop = async () => {
    setState("busy");
    // The run says by itself that it is over, a moment later.
    await api.cancel(base, runId).then(onClose, () => setState("failed"));
  };
  return (
    <Sheet title="Stop the team?" onClose={onClose}>
      {goal ? <p className="m-sub m-clamp">{goal}</p> : null}
      {state === "failed" ? (
        <p role="alert" className="m-err">
          Couldn't stop it. Try again.
        </p>
      ) : null}
      <div className="m-stackv">
        <button type="button" className="m-btn main" disabled={state === "busy"} onClick={() => void stop()}>
          {state === "busy" ? "Stopping…" : "Yes, stop"}
        </button>
        <button type="button" className="m-btn" onClick={onClose}>
          Keep going
        </button>
      </div>
    </Sheet>
  );
}
