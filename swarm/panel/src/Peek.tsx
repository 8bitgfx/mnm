// The card that shows while the pointer rests on an AI.
import type { CSSProperties } from "react";

import { modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { Doing } from "./Doing";

export function Peek({ orb }: { orb: Orb }) {
  return (
    <div className="m-peek" data-above={orb.y > 50 || undefined} style={{ "--x": orb.x, "--y": orb.y } as CSSProperties} aria-hidden>
      <b>{orb.name}</b>
      <p className="m-sub">
        {modelName(orb.model)}
        {orb.big && orb.doing ? `. ${orb.doing}` : ""}
      </p>
      <Doing orb={orb} />
      <p className="m-now">
        <small>Status</small>
        {standing(orb)}
      </p>
    </div>
  );
}
