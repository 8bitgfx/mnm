// An agent asks for a key: in the corner, or on top of the list of keys when it was put away.
import { KeyRoundIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { Asking, type Placed } from "./Asking";
import { whyNot } from "./failed";
import { changeKeys } from "./live";
import type { KeyAsk } from "./types";

const siteOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

export function KeyPopup({ ask, ...placed }: { ask: KeyAsk } & Placed) {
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
    <Asking {...placed} icon={<KeyRoundIcon />} title={ask.had ? `New ${ask.name}?` : `Add ${ask.name}?`} why={ask.why} by={ask.by}>
      <form
        className="m-asking-key"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) void send((b) => api.keySave(b, ask.name, value, ask.why));
        }}
      >
        <input type="password" autoComplete="off" spellCheck={false} aria-label={ask.name} placeholder="Paste the key" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="m-small main" disabled={busy || !value.trim()}>
          Save
        </button>
      </form>
      <div className="m-asking-row">
        {site ? (
          <a href={ask.url} target="_blank" rel="noreferrer">
            {`Get it on ${site}`}
          </a>
        ) : null}
        <button type="button" className="m-small" disabled={busy} onClick={() => void send((b) => api.keyNo(b, ask.name))}>
          No
        </button>
      </div>
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </Asking>
  );
}
