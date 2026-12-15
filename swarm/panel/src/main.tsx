import { useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";

import { api } from "./api";
import { folderName, HostContext, type Host } from "./host";
import { loadActiveRun, refreshModels, startLive } from "./live";
import { PanelBody } from "./PanelBody";
import { useActiveRunId, useInspectorData, useInspectorUi } from "./store";
import { useMountEffect } from "./useMountEffect";
import "./mnm.css";

const params = new URLSearchParams(location.search);
useInspectorUi.setState({ baseUrl: location.origin });

// Light or dark follows the system; ?theme= overrides it.
const dark = matchMedia("(prefers-color-scheme: dark)");
const paint = () => document.documentElement.classList.toggle("dark", params.has("theme") ? params.get("theme") === "dark" : dark.matches);
paint();
dark.addEventListener("change", paint);

function App() {
  const up = useInspectorData((s) => s.server === "up");
  const shown = useInspectorData((s) => s.eventsRun);
  const hasModels = useInspectorData((s) => s.models !== null);
  const runs = useInspectorData((s) => s.runs);
  const active = useActiveRunId();
  useMountEffect(() => startLive());
  useEffect(() => {
    if (up && active !== null && active !== shown) void loadActiveRun().catch(() => {});
  }, [up, active, shown]);
  useEffect(() => {
    if (up && !hasModels) void refreshModels().catch(() => {});
  }, [up, hasModels]);
  const host = useMemo<Host>(() => {
    const paths = [...new Set([params.get("project"), ...runs.map((r) => r.project)])].filter((p) => !!p) as string[];
    return {
      projects: paths.map((path) => ({ name: folderName(path), path })),
      current: paths[0] ?? null,
      pickFolder: async (from) => (await api.pickFolder(location.origin, from)).path,
    };
  }, [runs]);
  return (
    <HostContext value={host}>
      <main data-mnm="" className="m-page">
        <PanelBody />
      </main>
    </HostContext>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
