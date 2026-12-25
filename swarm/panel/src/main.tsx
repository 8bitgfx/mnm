// The panel without T3 Code's source around it: a page in the browser, or the dock that setup adds to a copy of T3 Code's frontend.
import { useMemo } from "react";
import { createRoot } from "react-dom/client";

import { api, DEFAULT_BASE } from "./api";
import { Dock } from "./Dock";
import { folderName, HostContext, openLabs, sameFolder, type Host } from "./host";
import { KeyPopup } from "./KeyPopup";
import { PanelBody } from "./PanelBody";
import { useInspectorData, useInspectorUi } from "./store";
import { useLive } from "./useLive";
import "./mnm.css";

type Bridge = { pickFolder?: (options?: { initialPath: string }) => Promise<string | null> };

const params = new URLSearchParams(location.search);
const inT3 = location.protocol === "t3code:" || params.has("dock");
const base = inT3 ? DEFAULT_BASE : location.origin;
useInspectorUi.setState({ baseUrl: base });

function App() {
  useLive();
  const runs = useInspectorData((s) => s.runs);
  const setOpen = useInspectorUi((s) => s.setOpen);
  const away = useInspectorUi((s) => s.away);
  const host = useMemo<Host>(() => {
    const all = [params.get("project"), ...runs.map((r) => r.project)].filter((p) => !!p) as string[];
    const paths = all.filter((p, i) => all.findIndex((q) => sameFolder(p, q)) === i);
    const pick = (window as { desktopBridge?: Bridge }).desktopBridge?.pickFolder;
    return {
      projects: paths.map((path) => ({ name: folderName(path), path })),
      current: paths[0] ?? null,
      ...(!away && { pickFolder: async (from: string | null) => (pick ? await pick(from ? { initialPath: from } : undefined) : (await api.pickFolder(base, from)).path) }),
      ...(inT3 && { openLabs, hide: () => setOpen(false) }),
    };
  }, [runs, setOpen, away]);
  return (
    <HostContext value={host}>
      <KeyPopup />
      {inT3 ? (
        <Dock />
      ) : (
        <main data-mnm="" className="m-page">
          <PanelBody />
        </main>
      )}
    </HostContext>
  );
}

if (inT3) {
  // T3 Code draws its window after this runs, and again when it changes pages, so the dock moves in whenever its place appears.
  const side = document.createElement("div");
  side.className = "m-side";
  const moveIn = () => {
    if (!side.isConnected) document.querySelector('[data-slot="sidebar-wrapper"]')?.append(side);
  };
  new MutationObserver(moveIn).observe(document.documentElement, { childList: true, subtree: true });
  moveIn();
  createRoot(side).render(<App />);
} else {
  // Light or dark follows the system; ?theme= overrides it.
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const paint = () => document.documentElement.classList.toggle("dark", params.has("theme") ? params.get("theme") === "dark" : dark.matches);
  paint();
  dark.addEventListener("change", paint);
  createRoot(document.getElementById("root")!).render(<App />);
}
