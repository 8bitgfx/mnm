// The live view under the stage while a run goes on: who is at work and on what, with a ticking clock, and the last few things said or done.
import { useEffect, useState } from "react";

import { modelName } from "./brands";
import type { Orb } from "./cast";
import { ago, atWork, clock, latest } from "./feed";
import type { SwarmEvent } from "./types";
import { AiLogo } from "./ui";

/** Ticks once a second. Only this card re-draws with it, never the stage. */
function useTick() {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the clock on screen has to move
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function Happening({ orbs, events, onPick }: { orbs: ReadonlyArray<Orb>; events: ReadonlyArray<SwarmEvent>; onPick: (key: string) => void }) {
  const now = useTick();
  const working = atWork(orbs, events).slice(0, 5);
  const feed = latest(events, 4);
  if (!working.length && !feed.length) return null;
  return (
    <section className="m-live" aria-label="Live">
      <h3 className="m-live-head">
        <i className="m-pulse" aria-hidden />
        Live
        <span>{working.length ? `${working.length} at work` : "Between steps"}</span>
      </h3>
      {working.length ? (
        <div className="m-live-work">
          {working.map(({ orb, last, since }) => (
            <button key={orb.key} type="button" className="m-live-row" onClick={() => onPick(orb.key)}>
              <span className="m-live-face">
                <AiLogo model={orb.model} size={28} />
              </span>
              <span className="grow">
                <b className="m-one">
                  {orb.name}
                  {orb.model ? <em> · {modelName(orb.model)}</em> : null}
                </b>
                <small key={last?.i} className="m-live-what">{last?.text ?? orb.doing}</small>
              </span>
              {since ? (
                <time className="m-live-clock" title={last ? `Last heard ${ago(last.at, now)}` : undefined}>
                  {clock(since, now)}
                </time>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      <ol className="m-feed" aria-live="off">
        {feed.map((h) => (
          <li key={h.i} data-look={h.look}>
            <i aria-hidden />
            <span className="grow">
              <b>{h.who}</b> {h.text}
            </span>
            <time>{ago(h.at, now)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}
