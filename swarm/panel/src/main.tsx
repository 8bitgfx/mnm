import { useMemo } from "react";
import { createRoot } from "react-dom/client";

import { api } from "./api";
import { folderName, HostContext, type Host } from "./host";
import { PanelBody } from "./PanelBody";
import { useInspectorData, useInspectorUi } from "./store";
import { useLive } from "./useLive";
import "./mnm.css";

const params = new URLSearchParams(location.search);
useInspectorUi.setState({ baseUrl: location.origin });

// Light or dark follows the system; ?theme= overrides it.
const dark = matchMedia("(prefers-color-scheme: dark)");
const paint = () => document.documentElement.classList.toggle("dark", params.has("theme") ? params.get("theme") === "dark" : dark.matches);
paint();
dark.addEventListener("change", paint);

function App() {
  useLive();
  const runs = useInspectorData((s) => s.runs);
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
