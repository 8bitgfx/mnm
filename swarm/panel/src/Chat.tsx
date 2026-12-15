import type { ReactNode } from "react";

import { modelName } from "./brands";
import { phaseLabel, plainLine } from "./plain";
import type { RunState } from "./reducer";
import type { SwarmEvent } from "./types";
import { Sheet } from "./Sheet";
import { AiLogo } from "./ui";

function Them({ who, model, children }: { who: string; model: string | null; children: ReactNode }) {
  return (
    <div className="m-msg">
      <AiLogo model={model} size={30} />
      <div>
        <small>{who}</small>
        <p>{children}</p>
      </div>
    </div>
  );
}
function Me({ children }: { children: ReactNode }) {
  return (
    <div className="m-msg me">
      <div>
        <p>{children}</p>
      </div>
    </div>
  );
}

/** The team's conversation, as messages. */
export function Chat(props: {
  run: RunState;
  events: ReadonlyArray<SwarmEvent>;
  onClose: () => void;
}) {
  const modelOf = (who: string) => props.run.said.findLast((s) => s.who === who)?.model ?? null;
  const row = (e: SwarmEvent, key: string) => {
    switch (e.type) {
      case "phase":
        return (
          <p key={key} className="m-when">
            {phaseLabel(e.phase)}
          </p>
        );
      case "start":
        return e.goal ? <Me key={key}>{e.goal}</Me> : null;
      case "question":
        return e.state === "answered" ? (
          e.choice ? (
            <Me key={key}>{e.choice}</Me>
          ) : null
        ) : (
          <Them key={key} who="Questioner" model={modelOf("Questioner")}>
            {e.title}
          </Them>
        );
      case "said":
        return e.quiet ? null : (
          <Them key={key} who={e.who} model={e.model ?? null}>
            {plainLine(e)}
          </Them>
        );
      case "rule":
        return (
          <p key={key} className="m-when">
            {plainLine(e)}
          </p>
        );
      case "steer":
        return <Me key={key}>{`To ${e.to === "all" ? "everyone" : e.to}: ${e.text}`}</Me>;
      case "reply":
        return (
          <Them key={key} who={e.who} model={e.model ?? null}>
            {e.text}
          </Them>
        );
      case "debate":
        return (
          <Them key={key} who={e.from} model={modelOf(e.from)}>
            {plainLine(e)}
          </Them>
        );
      case "job":
        return e.state === "done" || e.state === "failed" ? (
          <Them key={key} who={modelName(e.model)} model={e.model ?? null}>
            {plainLine(e)}
          </Them>
        ) : null;
      default:
        return null;
    }
  };
  return (
    <Sheet title="Chat" full onClose={props.onClose}>
      {props.events.length || props.run.thinking.length ? (
        <>
          {props.events.map((e, i) => row(e, `${e.at}-${i}`))}
          {props.run.thinking.map((t) => (
            <Them key={t.who} who={t.who} model={t.model ?? null}>
              <span className="m-typing" role="status" aria-label={`${t.who} is thinking`}>
                <i />
                <i />
                <i />
              </span>
            </Them>
          ))}
          <div ref={(el) => el?.scrollIntoView({ block: "end" })} />
        </>
      ) : (
        <p className="m-when">Nobody has said anything yet.</p>
      )}
    </Sheet>
  );
}
