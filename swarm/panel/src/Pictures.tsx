// The pictures of the first-run screen. Each shows what the words or the choices under it mean, and changes as they are tapped.
import { CheckIcon, EllipsisIcon, ShieldCheckIcon, XIcon } from "lucide-react";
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

/** Three AIs from three companies round one table, each checking the next: what MnM is, in one look. */
export function MeetPicture() {
  const who = [
    { model: "claude-opus", x: 0, y: -58, sign: "done" },
    { model: "gpt-5", x: 64, y: 34, sign: "working" },
    { model: "gemini-3", x: -64, y: 34, sign: "done" },
  ] as const;
  return (
    <div className="m-pic" aria-hidden>
      <svg viewBox="0 0 100 100" className="m-pic-table">
        <circle cx={50} cy={50} r={36} />
        <path className="m-pic-pass" d="M 61 16 A 36 36 0 0 1 84 62" />
        <path className="m-pic-pass" d="M 72 80 A 36 36 0 0 1 28 80" />
        <path className="m-pic-pass" d="M 16 62 A 36 36 0 0 1 39 16" />
      </svg>
      <svg viewBox="28 28 44 44" className="m-pic-mark">
        <Mark on />
      </svg>
      {who.map((w, i) => (
        <span key={w.model} className="m-pic-ai" style={{ "--px": `${w.x}px`, "--py": `${w.y}px`, "--i": i } as CSSProperties}>
          <AiLogo model={w.model} size={46} />
          <i className="m-pic-sign" data-look={w.sign}>{w.sign === "done" ? <CheckIcon /> : <EllipsisIcon />}</i>
        </span>
      ))}
    </div>
  );
}

/** The colours and signs of the stage, so they are known before the first run. */
export function SignsPicture() {
  const signs = [
    { look: "working", says: "Working", icon: <EllipsisIcon /> },
    { look: "done", says: "Done", icon: <CheckIcon /> },
    { look: "failed", says: "Failed", icon: <XIcon /> },
    { look: "waiting", says: "Waiting", icon: null },
  ];
  return (
    <ul className="m-legend m-pic-legend">
      {signs.map((s) => (
        <li key={s.look} data-look={s.look}>
          <i>{s.icon}</i>
          {s.says}
        </li>
      ))}
    </ul>
  );
}
