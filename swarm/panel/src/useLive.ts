import { useEffect } from "react";

import { useAutoShow } from "./autoshow";
import { keepComputers } from "./computer";
import { loadActiveRun, refreshFirstRun, refreshModels, refreshReports, startLive } from "./live";
import { useActiveRunId, useInspectorData, useInspectorUi } from "./store";
import { useMountEffect } from "./useMountEffect";

/** Connects the panel to the server and keeps what it shows up to date. Call it once, at the top. */
export function useLive() {
  const up = useInspectorData((s) => s.server === "up");
  const shown = useInspectorData((s) => s.eventsRun);
  const hasModels = useInspectorData((s) => s.models !== null);
  const active = useActiveRunId();
  const base = useInspectorUi((s) => s.baseUrl);
  useMountEffect(() => keepComputers());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one stream, from the server the panel shows now
  useEffect(() => startLive(), [base]);
  useAutoShow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the run the panel should show
  useEffect(() => {
    if (up && active !== null && active !== shown) void loadActiveRun().catch(() => {});
  }, [up, active, shown]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the model list once the server is up
  useEffect(() => {
    if (up && !hasModels) void refreshModels().catch(() => {});
  }, [up, hasModels]);
  const looked = useInspectorData((s) => s.firstRun !== null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks once what is still to set up
  useEffect(() => {
    if (up && !looked) void refreshFirstRun().catch(() => {});
  }, [up, looked]);
  const ended = useInspectorData((s) => s.run.endedAt);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a run that ends may have noted something, and the menu counts what waits for the user
  useEffect(() => {
    if (up) void refreshReports().catch(() => {});
  }, [up, ended]);
}
