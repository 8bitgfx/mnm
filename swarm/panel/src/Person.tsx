// One AI up close: who it is, what it did, and a box to talk to it.
import { ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { colorOf, modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { Doing } from "./Doing";
import { formatDuration } from "./plain";
import type { RunState } from "./reducer";
import { Sheet } from "./Sheet";
import { useInspectorUi } from "./store";
import { AiLogo, Switch } from "./ui";

function Talk({ who, busy, runId, talk }: { who: string; busy: boolean; runId: string; talk: RunState["talk"] }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [text, setText] = useState("");
  const [always, setAlways] = useState(false);
  const [state, setState] = useState<"" | "sending" | "failed">("");
  const said = talk.filter((t) => t.who === who || t.who === "all");
  const waiting = !busy && said.at(-1)?.mine === true;
  const send = async () => {
    if (!text.trim() || state === "sending") return;
    setState("sending");
    try {
      await api.tell(base, runId, who, text.trim(), always);
      setText("");
      setAlways(false);
      setState("");
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      {said.map((t, i) => (
        <div key={i} className={t.mine ? "m-msg me" : "m-msg"}>
          <div>
            {t.mine && t.from !== "The user" ? <small>{t.from}</small> : null}
            <p>{t.text}</p>
          </div>
        </div>
      ))}
      {waiting ? (
        <div className="m-msg">
          <span className="m-typing" role="status" aria-label={`${who} is answering`}>
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : null}
      <form
        className="m-box"
        style={{ marginTop: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          rows={1}
          aria-label={`Message to ${who}`}
          placeholder={`Message ${who}`}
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
        {state === "failed" ? "That didn't go through. Try again." : busy ? "Busy right now. They read it at their next step." : "They answer here, and the team hears it too."}
      </p>
    </>
  );
}

export function Person({ orb, run, runId, onClose }: { orb: Orb; run: RunState; runId: string | null; onClose: () => void }) {
  const why = orb.why?.split(":")[0];
  const rows = [
    orb.name ? (["Model", modelName(orb.model)] as const) : null,
    orb.seconds ? (["Time", formatDuration(orb.seconds)] as const) : null,
    why ? (["Why this one", why] as const) : null,
  ].filter((r) => r !== null);
  return (
    <Sheet title={orb.name || modelName(orb.model)} tint={colorOf(orb.model)} onClose={onClose}>
      <div className="m-person">
        <AiLogo model={orb.model} size={84} />
        <p className="m-q">{orb.doing}</p>
        {orb.name ? <p className="m-sub">{standing(orb)}</p> : null}
      </div>
      {orb.said ? <p>{orb.said}</p> : null}
      {rows.length ? (
        <div className="m-list">
          {rows.map(([name, value]) => (
            <div key={name} className="m-row">
              <span className="grow">{name}</span>
              <span style={{ color: "var(--m-dim)" }}>{value}</span>
            </div>
          ))}
        </div>
      ) : null}
      {orb.name ? <Doing orb={orb} full /> : null}
      {orb.to && runId ? <Talk who={orb.to} busy={orb.state === "working" || orb.state === "retrying"} runId={runId} talk={run.talk} /> : null}
    </Sheet>
  );
}
