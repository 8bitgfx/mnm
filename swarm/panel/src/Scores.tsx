// How old the scores are that MnM picks models by, and a button that asks for new ones now.
import { useState } from "react";

import { api } from "./api";
import { Name } from "./Choices";
import { SCORES_INFO } from "./options";
import { useInspectorData, useInspectorUi } from "./store";
import type { ModelsResponse } from "./types";

export function Scores({ models }: { models: ModelsResponse }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const setModels = useInspectorData((s) => s.setModels);
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const times = Object.values(models.scoresAt ?? {});
  const at = times.length ? new Date(Math.min(...times)).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;
  const says = state === "failed" ? "That didn't work. Try again." : `${at ? `From ${at}, renewed every week` : "None yet"}${models.scoresKey === false ? ". Without an Artificial Analysis key" : ""}`;
  return (
    <div className="m-row">
      <div className="grow">
        <Name name="Model scores" info={SCORES_INFO} />
        <small>{says}</small>
      </div>
      <button
        type="button"
        className="m-done"
        disabled={state === "busy"}
        onClick={() => {
          setState("busy");
          api.refreshScores(base).then((m) => { setModels(m); setState(""); }, () => setState("failed"));
        }}
      >
        {state === "busy" ? "Getting…" : "Refresh"}
      </button>
    </div>
  );
}
