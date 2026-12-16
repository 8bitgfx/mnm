// The card that shows while the pointer rests on an AI.
import type { CSSProperties } from "react";

import { modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { Doing } from "./Doing";
import type { Place } from "./seats";

export function Peek({ orb, at, boss }: { orb: Orb; at: Place; boss?: string | undefined }) {
  const role = orb.boss ? (boss ? `Works for ${boss}` : "") : orb.doing;
  return (
    <div className="m-peek" data-above={at.y > 50 || undefined} style={{ "--x": at.x, "--y": at.y, "--half": at.size / 2 } as CSSProperties} aria-hidden>
      <b>{orb.name}</b>
      <p className="m-sub">{[orb.model ? modelName(orb.model) : "", role].filter(Boolean).join(". ")}</p>
      <Doing orb={orb} />
      <p className="m-now">
        <small>Status</small>
        {standing(orb)}
      </p>
    </div>
  );
}
