// The popup in which an agent asks for a key. On top of all of T3 Code, also while the panel is folded. It takes no focus by itself: the user may be typing in a chat.
import { useState } from "react";
import { createPortal } from "react-dom";

import { api } from "./api";
import { whyNot } from "./failed";
import { changeKeys } from "./live";
import { useInspectorData } from "./store";
import type { KeyAsk } from "./types";

const siteOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

function Ask({ ask, more }: { ask: KeyAsk; more: number }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const site = siteOf(ask.url);
  const send = async (what: Parameters<typeof changeKeys>[0]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await changeKeys(what);
    } catch (e) {
      setError(whyNot(e));
      setBusy(false);
    }
  };
  return (
    <form
      className="m-keyask"
      data-mnm=""
      role="dialog"
      aria-label={`${ask.by} asks for ${ask.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void send((b) => api.keySave(b, ask.name, value, ask.why));
      }}
    >
      <p className="m-keyask-title">{`${ask.by} asks for a key`}</p>
      <p className="m-keyask-name">{ask.name}</p>
      <p>{ask.why}</p>
      {ask.had ? <p className="m-sub">You have one of that name. This one replaces it.</p> : null}
      {site ? (
        <p>
          <a href={ask.url} target="_blank" rel="noreferrer">
            {`Get it on ${site}`}
          </a>
        </p>
      ) : null}
      <div className="m-key">
        <input type="password" autoComplete="off" spellCheck={false} aria-label={ask.name} placeholder="Paste the key" value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      <p className="m-sub">MnM keeps it for good. Your agents can use it, and MnM hides it in what their commands print.</p>
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
      <div className="m-keyask-do">
        <button type="button" className="m-btn" disabled={busy} onClick={() => void send((b) => api.keyNo(b, ask.name))}>
          No
        </button>
        <button type="submit" className="m-btn main" disabled={busy || !value.trim()}>
          Save
        </button>
      </div>
      {more ? <p className="m-sub">{`${more} more after this.`}</p> : null}
    </form>
  );
}

export function KeyPopup() {
  const asks = useInspectorData((s) => s.keyring?.asks);
  const down = useInspectorData((s) => s.server === "down");
  const ask = asks?.[0];
  // A new question starts with an empty box, so a key never ends up under another name.
  return ask && !down ? createPortal(<Ask key={`${ask.name} ${ask.at}`} ask={ask} more={asks!.length - 1} />, document.body) : null;
}
