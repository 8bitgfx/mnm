// The pictures of the first-run screen. Each shows what the choices under it do, and changes as they are tapped.
import { CheckIcon, ShieldCheckIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { progress } from "./milestones";
import { emptyRun } from "./reducer";
import { AiLogo, Mark, Ring } from "./ui";

/** Everybody around the ring. Who is switched off fades. `ready`: they can start. */
export function TeamPicture({ team, ready = false }: { team: ReadonlyArray<{ id: string; on: boolean }>; ready?: boolean }) {
  return (
    <div className="m-pic" aria-hidden>
      <svg viewBox="28 28 44 44" className="m-pic-ring">
        <Ring value={progress(emptyRun)} />
        <Mark on={!ready} />
      </svg>
      {ready ? (
        <span className="m-pic-ok">
          <CheckIcon />
        </span>
      ) : null}
      {team.slice(0, 8).map((m, i, all) => {
        // Left and right of the ring, never above or below it: there is no room.
        const left = i % 2 === 0, row = Math.floor(i / 2), rows = Math.ceil((all.length - (left ? 0 : 1)) / 2), y = row - (rows - 1) / 2;
        const style = { "--px": `${(left ? -1 : 1) * (118 - Math.abs(y) * 14 + (rows > 2 ? (row % 2) * 46 : 0))}px`, "--py": `${y * (rows > 2 ? 40 : 58)}px`, "--i": i } as CSSProperties;
        return (
          <span key={m.id} className="m-pic-ai" data-off={m.on ? undefined : ""} style={style}>
            <AiLogo model={m.id} size={44} />
          </span>
        );
      })}
    </div>
  );
}

/** The work in the middle, and somebody from another company on each side of it. */
export function CheckPicture({ who }: { who: ReadonlyArray<string> }) {
  return (
    <div className="m-pic" aria-hidden>
      {[0, 1].map((i) => (
        <span key={i} className="m-pic-side" data-right={i ? "" : undefined}>
          {who[i] ? <AiLogo key={who[i]} model={who[i]} size={54} /> : <i className="m-pic-none" />}
          <b data-on={who[i] ? "" : undefined} />
        </span>
      ))}
      <span className="m-pic-page">
        <i /><i /><i /><i />
        <span className="m-badge" data-on={who.length > 1 ? "" : undefined}>
          <ShieldCheckIcon />
        </span>
      </span>
    </div>
  );
}

/** The same answer, as a wall of text or in plain words. */
export function AnswerPicture({ simple }: { simple: boolean }) {
  return (
    <div className="m-pic" aria-hidden>
      <span className="m-pic-answer" data-simple={simple || undefined}>
        {simple ? (
          <>
            <b>Keep the old server for now.</b>
            <span><i />It is fast enough.</span>
            <span><i />A new one costs twice as much.</span>
          </>
        ) : (
          [96, 88, 99, 74, 93, 97, 82].map((w, i) => <em key={i} style={{ width: `${w}%` }} />)
        )}
      </span>
    </div>
  );
}
