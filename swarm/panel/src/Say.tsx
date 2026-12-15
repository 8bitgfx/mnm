// The box to type a message to one AI, or to everyone.
import { ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { useInspectorUi } from "./store";
import { Switch } from "./ui";

/** `to` is a name, or "all". `note` says when they read it. */
export function Say({ to, name, runId, note }: { to: string; name: string; runId: string; note: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [text, setText] = useState("");
  const [always, setAlways] = useState(false);
  const [state, setState] = useState<"" | "sending" | "failed">("");
  const send = async () => {
    if (!text.trim() || state === "sending") return;
    setState("sending");
    try {
      await api.tell(base, runId, to, text.trim(), always);
      setText("");
      setAlways(false);
      setState("");
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      <form
        className="m-box"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          rows={1}
          aria-label={`Message ${name}`}
          placeholder={`Message ${name}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void send();
          }}
        />
        <button type="submit" className="m-send" aria-label="Send" disabled={!text.trim() || state === "sending"}>
          <ArrowUpIcon />
        </button>
      </form>
      {text.trim() ? (
        <div className="m-row" style={{ padding: "8px 0" }}>
          <span className="grow">
            Always
            <small>Keep this as a rule for this project</small>
          </span>
          <Switch on={always} label="Always" onChange={setAlways} />
        </div>
      ) : null}
      <p className="m-note" role={state === "failed" ? "alert" : undefined}>
        {state === "failed" ? "That didn't go through. Try again." : note}
      </p>
    </>
  );
}
