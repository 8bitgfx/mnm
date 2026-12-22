// "Go on with this" on a finished job: the user says what is new, and a new run goes on from this one, in the same tab. The tap is the go-ahead.
import { ArrowUpIcon, CornerDownRightIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { whyNotStarted } from "./failed";
import { showStarted } from "./live";
import { useInspectorUi } from "./store";

export function GoOn({ runId }: { runId: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await showStarted(await api.goOn(base, runId, text.trim()));
      setText("");
      setOpen(false);
    } catch (e) {
      setError(whyNotStarted(e, "go on"));
    } finally {
      setBusy(false);
    }
  };
  if (!open) {
    return (
      <button type="button" className="m-row" onClick={() => setOpen(true)}>
        <CornerDownRightIcon className="lead" aria-hidden />
        <span className="grow">Go on with this</span>
      </button>
    );
  }
  return (
    <div>
      <form
        className="m-box"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <textarea
          rows={2}
          maxLength={50000}
          autoFocus
          aria-label="What's new"
          placeholder="Wait, but… What's new, or what should the team look at now?"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void go();
          }}
        />
        <button type="submit" className="m-send" aria-label="Go on" disabled={!text.trim() || busy}>
          <ArrowUpIcon />
        </button>
      </form>
      <p className="m-note">{busy ? "Starting…" : "A new run goes on from this one: it knows what was asked, found and left open."}</p>
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </div>
  );
}
