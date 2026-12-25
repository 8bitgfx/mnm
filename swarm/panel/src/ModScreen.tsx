// A mod's own screen, shut in: it can't reach the panel, this computer or the network. It hears how things stand, and may ask for the mod's own actions.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { api } from "./api";
import { FIRST, heard, screenDoc, type Theme } from "./modlist";
import { useInspectorData, useInspectorUi } from "./store";
import type { Mod } from "./types";
import { useMountEffect } from "./useMountEffect";

const themeNow = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light");
const onTheme = (changed: () => void) => {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => watch.disconnect();
};

/** `full`: it fills the place it is in and scrolls by itself. Otherwise it is as high as it says. */
export function ModScreen({ mod, onAct, full = false }: { mod: Mod; onAct: (action: string) => void; full?: boolean }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [doc, setDoc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void api.modScreen(base, mod.id).then(({ html }) => setDoc(screenDoc(String(html ?? ""), themeNow())), () => setFailed(true));
  };
  useMountEffect(load);
  if (failed)
    return (
      <>
        <p role="alert" className="m-err">Its screen didn't open.</p>
        <button type="button" className="m-link" onClick={load}>
          Try again
        </button>
      </>
    );
  return doc === null ? <p className="m-when">One moment.</p> : <Frame doc={doc} mod={mod} onAct={onAct} full={full} />;
}

function Frame({ doc, mod, onAct, full }: { doc: string; mod: Mod; onAct: (action: string) => void; full: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(FIRST);
  const theme = useSyncExternalStore(onTheme, themeNow);
  const all = useInspectorData((s) => s.runs);
  // As text, so it is only told what is really new.
  const state = JSON.stringify({ type: "mnm-state", status: mod.status, theme, view: full ? "full" : "small", runs: all.filter((r) => !r.endedAt).map(({ id, goal }) => ({ id, goal })) });
  // The screen has no address of its own, so "*" is the only way to name it. Only this frame gets it.
  const tell = () => frame.current?.contentWindow?.postMessage(JSON.parse(state), "*");
  const latest = useRef(state);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the mod's screen, a page of its own, what changed
  useEffect(() => {
    latest.current = state;
    tell();
  }, [state]);
  // While the sheet still slides in, the browser may not lay the frame out: once it is in sight, the screen can measure itself.
  useMountEffect(() => {
    const seen = new IntersectionObserver(([e]) => e?.isIntersecting && frame.current?.contentWindow?.postMessage(JSON.parse(latest.current), "*"));
    if (frame.current) seen.observe(frame.current);
    return () => seen.disconnect();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to the mod's screen
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const said = heard(e.data, mod.actions);
      if (said?.type === "ready") tell();
      if (said?.type === "act") onAct(said.action);
      if (said?.type === "height") setHeight(said.px);
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  });
  return <iframe ref={frame} className="m-mod-screen" title={`${mod.name}: its screen`} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} style={{ height: full ? "100%" : height, colorScheme: theme }} onLoad={tell} />;
}
