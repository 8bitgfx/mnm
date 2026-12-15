import { useEffect } from "react";

import { loadActiveRun, refreshModels, startLive } from "./live";
import { useActiveRunId, useInspectorData } from "./store";
import { useMountEffect } from "./useMountEffect";

/** Connects the panel to the server and keeps what it shows up to date. Call it once, at the top. */
export function useLive() {
  const up = useInspectorData((s) => s.server === "up");
  const shown = useInspectorData((s) => s.eventsRun);
  const hasModels = useInspectorData((s) => s.models !== null);
  const active = useActiveRunId();
  useMountEffect(() => startLive());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the run the panel should show
  useEffect(() => {
    if (up && active !== null && active !== shown) void loadActiveRun().catch(() => {});
  }, [up, active, shown]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the model list once the server is up
  useEffect(() => {
    if (up && !hasModels) void refreshModels().catch(() => {});
  }, [up, hasModels]);
}
