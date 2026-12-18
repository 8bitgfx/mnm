// Settings: which version of MnM is installed, whether there is a newer one, and a button to look or to update.
import { useEffect, useState } from "react";

import { api } from "./api";
import { useInspectorData, useInspectorUi } from "./store";
import type { UpdateState } from "./types";
import { useMountEffect } from "./useMountEffect";
import { versionLine } from "./uptodate";

/** What the server says about an update. When a new panel waits, it comes in at the next pause (autoshow.ts), or now with the button. */
export function UpdateNews({ text }: { text: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const waiting = useInspectorData((s) => s.waiting);
  const [busy, setBusy] = useState(false);
  if (!waiting) return <p className="m-when">{text}</p>;
  return (
    <div className="m-row">
      <small className="grow">A new version of this panel is ready. It comes in when you pause; nothing is lost.</small>
      <button
        type="button"
        className="m-done"
        style={{ flex: "none" }}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          // T3 Code reloads its window when the new one is in place.
          void api.showUpdate(base).catch(() => setBusy(false));
        }}
      >
        {busy ? "One moment…" : "Show it now"}
      </button>
    </div>
  );
}

export function Version() {
  const base = useInspectorUi((s) => s.baseUrl);
  const [state, setState] = useState<UpdateState | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // The version being installed, from the moment the user said yes.
  const [target, setTarget] = useState<string | null>(null);
  const restart = useInspectorData((s) => (s.waiting ? s.news : null));
  // It looks again now and then: an update can come in while this is open.
  useMountEffect(() => {
    const look = () => void api.update(base).then((now) => setState((old) => (old?.installing ? old : now)), () => {});
    look();
    const timer = setInterval(look, 5000);
    return () => clearInterval(timer);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the server is replaced by the update, so it is asked until it is back
  useEffect(() => {
    if (!state?.installing) return;
    const timer = setInterval(() => {
      void api.update(base).then((now) => {
        if (now.installing) return;
        setState(now);
        if (!target) return;
        setSaid(now.commit === target ? "The new version is in." : now.failed ? "It didn't install. The version you had still works." : "Nothing was installed. Try again in a few minutes.");
        setTarget(null);
      }, () => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [state?.installing, base, target]);

  // An older MnM can't tell.
  if (!state) return null;
  const { text, fix, button } = versionLine(state, asked);
  const press = async () => {
    setBusy(true);
    setSaid(null);
    try {
      if (button === "Update now") setTarget(state.newer);
      setState(await (button === "Update now" ? api.updateNow(base) : api.checkUpdate(base)));
      setAsked(true);
    } catch (e) {
      setTarget(null);
      setSaid(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const row = (
    <div className="m-row">
      <div className="grow" role="status">
        <small>{text}</small>
        {fix ? <code>{fix}</code> : null}
        {said ? <small>{said}</small> : null}
      </div>
      {button ? (
        <button type="button" className="m-done" style={{ flex: "none" }} disabled={busy} onClick={() => void press()}>
          {busy ? "One moment…" : button}
        </button>
      ) : null}
    </div>
  );
  return (
    <>
      {row}
      {restart ? <UpdateNews text={restart} /> : null}
    </>
  );
}
