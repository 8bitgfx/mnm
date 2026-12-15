import { CheckIcon, ShieldCheckIcon, XIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { colorOf, modelName, sweepOf } from "./brands";
import { standing, type Orb } from "./cast";
import type { Progress } from "./milestones";
import { useStill } from "./motion";
import { Peek } from "./Peek";
import { AiLogo, Mark, Ring, Total } from "./ui";

const busy = (o: Orb) => o.state === "working" || o.state === "retrying";

/** Sparks in the AI's own colour, flying from its logo into the ring. */
function Beam({ orb, still }: { orb: Orb; still: boolean }) {
  const d = Math.hypot(orb.x - 50, orb.y - 50) || 1;
  const path = `M${orb.x} ${orb.y}L${50 + ((orb.x - 50) / d) * 18.5} ${50 + ((orb.y - 50) / d) * 18.5}`;
  return (
    <g className="m-beam" style={{ color: colorOf(orb.model) }}>
      <path className="m-spoke" d={path} />
      {still
        ? null
        : [0, 0.6, 1.2].map((begin) => (
            <circle key={begin} className="m-dot" r={1} opacity={0}>
              <animateMotion dur="1.8s" begin={`${begin}s`} repeatCount="indefinite" path={path} calcMode="spline" keyTimes="0;1" keySplines=".4 0 .6 1" />
              <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.25;.75;1" dur="1.8s" begin={`${begin}s`} repeatCount="indefinite" />
            </circle>
          ))}
    </g>
  );
}

/** The swarm: the progress ring in the middle, every AI around them. */
export function Stage(props: {
  orbs: ReadonlyArray<Orb>;
  value: Progress;
  mood: "idle" | "busy" | "done" | "rest";
  onPick: (key: string) => void;
}) {
  const { orbs, value, mood, onPick } = props;
  const still = useStill();
  const crowded = orbs.length > 12;
  const counted = mood !== "idle" && value.total !== null;
  const [over, setOver] = useState<string | null>(null);
  const peek = orbs.find((o) => o.key === over && o.name);
  return (
    <div className="m-stage" data-mood={mood}>
      <svg viewBox="0 0 100 100" aria-hidden>
        {orbs.filter(busy).map((o) => (
          <Beam key={o.key} orb={o} still={still} />
        ))}
        <g className="m-rings">
          <Ring value={value} />
          <Mark on={!counted} />
          {counted ? <Total value={value} /> : null}
        </g>
        {mood === "done" ? <circle className="m-ripple" cx={50} cy={50} r={17} /> : null}
      </svg>
      <div className="m-orbit">
        {orbs.map((o, i) => {
          const size = o.big ? (crowded ? 44 : 54) : crowded ? 32 : 40;
          const style = {
            "--x": o.x,
            "--y": o.y,
            "--i": i,
            "--sweep": sweepOf(o.model),
            "--glow": colorOf(o.model),
            width: size,
            height: size,
          } as CSSProperties;
          if (o.state === "ghost") {
            return <span key={o.key} className="m-orb" data-state="ghost" style={style} title={o.name} />;
          }
          return (
            <button
              key={o.key}
              type="button"
              className="m-orb"
              data-state={o.state}
              style={style}
              onClick={() => {
                setOver(null);
                onPick(o.key);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setOver(o.key);
              }}
              onPointerLeave={() => setOver(null)}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible")) setOver(o.key);
              }}
              onBlur={() => setOver(null)}
              aria-label={`${o.name ? `${o.name}, ` : ""}${modelName(o.model)}, ${o.name ? standing(o) : "Ready"}`}
            >
              <span className="m-float">
                <AiLogo model={o.model} size={size} />
                {o.state === "done" && o.name && o.verdict !== "wrong" ? (
                  <span className="m-badge" style={{ background: o.verdict ? "var(--m-green)" : "var(--m-dim)" }}>
                    {o.verdict ? <ShieldCheckIcon /> : <CheckIcon />}
                  </span>
                ) : null}
                {o.state === "failed" || o.verdict === "wrong" ? (
                  <span className="m-badge" style={{ background: "var(--m-red)" }}>
                    <XIcon />
                  </span>
                ) : null}
                <span className={o.big && !crowded ? "m-tag" : "m-tag small"}>
                  {o.name && o.big && !crowded ? <b>{o.name}</b> : null}
                  {modelName(o.model)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {peek ? <Peek key={peek.key} orb={peek} /> : null}
    </div>
  );
}
