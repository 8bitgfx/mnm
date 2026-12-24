// What an agent wants to show to others waits here for the user's yes. What is shared by a yes stands in the settings, to be taken back.
import { useState } from "react";

import { api } from "./api";
import { whyNot } from "./failed";
import { folderName } from "./host";
import { useInspectorUi } from "./store";
import type { ShareRow } from "./types";
import { intoView, Long } from "./ui";
import { useMountEffect } from "./useMountEffect";

const EVERY = 5000;

function useShares() {
  const base = useInspectorUi((s) => s.baseUrl);
  const [rows, setRows] = useState<ReadonlyArray<ShareRow>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useMountEffect(() => {
    // An older MnM doesn't know this yet, and one that is off says nothing.
    const look = () => void api.shares(base).then(setRows, () => {});
    look();
    const timer = setInterval(look, EVERY);
    return () => clearInterval(timer);
  });
  const act = async (id: string, what: "yes" | "no" | "end") => {
    setBusy(true);
    setError("");
    try {
      setRows(await api.setShare(base, id, what));
    } catch (e) {
      setError(whyNot(e));
    }
    setBusy(false);
  };
  return { rows, busy, error, act };
}

/** The question itself, with everything that would go out. */
export function ShareAsk() {
  const { rows, busy, error, act } = useShares();
  const s = rows.find((x) => x.state === "asked");
  if (!s) return null;
  return (
    <section key={s.id} className="m-card m-ask" aria-label="Share this with others?" ref={intoView}>
      <p className="m-context">An agent wants to share this from {folderName(s.project)}. Everyone who can read the repo will see it.</p>
      <p className="m-q">{s.title}</p>
      {s.goal ? <Long className="m-sub" lines={8}>{s.goal}</Long> : null}
      {s.files.length ? <p className="m-sub">Files: {s.files.join(", ")}</p> : null}
      {s.check ? <p className="m-sub">Check: {s.check}</p> : null}
      {s.why ? <p className="m-sub">{s.why}</p> : null}
      <div className="m-stackv">
        <button type="button" className="m-btn pill" disabled={busy} onClick={() => void act(s.id, "yes")}>
          {s.kind === "goal" ? "Share it, and let MnM hand out the work" : "Share this task"}
        </button>
        <button type="button" className="m-btn pill" disabled={busy} onClick={() => void act(s.id, "no")}>
          Keep it private
        </button>
      </div>
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** The goals that are shared now, in the settings. */
export function SharedGoals() {
  const { rows, busy, error, act } = useShares();
  return (
    <>
      {rows
        .filter((s) => s.state === "on")
        .map((s) => (
          <div key={s.id} className="m-row">
            <span className="grow">
              {s.title}
              <small>
                Shared from {folderName(s.project)}, {s.parts === 1 ? "1 task" : `${s.parts} tasks`} so far
              </small>
              {s.why ? <small>{s.why}</small> : null}
            </span>
            <button type="button" className="m-done" aria-label={`Stop sharing: ${s.title}`} disabled={busy} onClick={() => void act(s.id, "end")}>
              Stop sharing
            </button>
          </div>
        ))}
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </>
  );
}
