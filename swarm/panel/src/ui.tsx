// The panel's small building blocks.
import { useId, useState, type CSSProperties, type ReactNode } from "react";

import { brandOf } from "./brands";
import type { Progress } from "./milestones";

/** As a ref: what somebody has to read now scrolls into sight. */
export const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/** The company's real logo on its own app icon colour. */
export function AiLogo({ model, size = 32 }: { model: string | null; size?: number }) {
  const b = brandOf(model);
  return (
    <span className="m-logo" style={{ width: size, height: size, background: b?.tile ?? "#8e8e93" }} role="img" aria-label={b?.name ?? "AI"}>
      {b ? (
        <img src={b.art} alt="" draggable={false} />
      ) : (
        <span style={{ fontSize: size * 0.45 }} aria-hidden>
          {(model?.split(/[:/]/).pop() ?? "?").charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

/** The parts of a run. On the ring each fills in the colour of done: colour means a state, never a part. */
export const STEPS = [
  { key: "plan", label: "Plan", color: "var(--m-done)" },
  { key: "build", label: "Build", color: "var(--m-done)" },
  { key: "check", label: "Check", color: "var(--m-done)" },
] as const;

/** The steps of this kind of run: in plan mode nothing is built. */
export const stepsOf = (value: Progress) => STEPS.filter((s) => value[s.key] !== null);

const R = 14.5;
const point = (deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${50 + R * Math.cos(a)} ${50 + R * Math.sin(a)}`;
};

/** One ring with a part for each step, parted by the mark's 30 degree cut. Drawn in a 100 by 100 box. */
export function Ring({ value, width = 3.6 }: { value: Progress; width?: number }) {
  const cut = useId();
  const steps = stepsOf(value), turn = 360 / steps.length;
  return (
    <>
      <mask id={cut} maskUnits="userSpaceOnUse" x={30} y={30} width={40} height={40}>
        <rect x={30} y={30} width={40} height={40} fill="#fff" />
        {steps.map(({ key }, i) => (
          <path key={key} d={`M50 ${50 - R}m-4 -6.93l8 13.86`} transform={`rotate(${i * turn} 50 50)`} stroke="#000" strokeWidth={width * 0.54} />
        ))}
      </mask>
      <g mask={`url(#${cut})`} strokeWidth={width}>
        {steps.map(({ key, color }, i) => {
          const d = `M${point(i * turn)}A${R} ${R} 0 0 1 ${point((i + 1) * turn)}`;
          const part = value[key] ?? 0;
          return (
            <g key={key} stroke={color} style={{ "--part": i } as CSSProperties}>
              <path className="m-arc off" d={d} />
              <path className="m-arc" d={d} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1 - part} opacity={part > 0 ? 1 : 0} />
            </g>
          );
        })}
      </g>
    </>
  );
}

/** A thin line that goes around outside the ring while code runs the checks. */
export const Scan = () => <circle className="m-scan" cx={50} cy={50} r={R + 3.2} pathLength={100} strokeDasharray="16 84" />;

/** The MnM mark (brand/mark.svg) in the middle of the ring while nothing runs. */
export function Mark({ on }: { on: boolean }) {
  return (
    <path
      className="m-mark"
      data-on={on || undefined}
      transform="translate(50 50) scale(0.02) translate(-380 -388)"
      d="M292.5 50L379.5 0L583.5 120L583.5 490L497.5 540L411.5 490L497.5 440L497.5 168ZM38.5 320L358.5 168L444.5 221L444.5 323L358.5 272L122.5 410L122.5 640L38.5 597ZM195.5 416L290.5 376L290.5 480L519.5 611L721.5 510L721.5 597L517.5 712L195.5 526ZM180.5 114L242.5 78L328.5 128L180.5 217ZM634.5 312L721.5 361L721.5 460L634.5 510ZM174.5 574L328.5 661L240.5 712L174.5 673Z"
    />
  );
}

/** Steps that are done, of those that are known. No percentage: nobody knows how long research takes. */
export function Total({ value }: { value: Progress }) {
  return (
    <text className="m-total" x={50} y={53}>
      {value.done}/{value.total}
    </text>
  );
}

/** A small ring for one number, such as quota left. */
export function Gauge({ percent }: { percent: number }) {
  const length = 2 * Math.PI * 12;
  const color =
    percent >= 40 ? "var(--m-done)" : percent >= 15 ? "var(--m-wait)" : "var(--m-fail)";
  return (
    <svg width={36} height={36} viewBox="0 0 32 32" role="img" aria-label={`${percent}% left`}>
      <g stroke={color} strokeWidth={3}>
        <circle className="m-ring m-track" cx={16} cy={16} r={12} />
        <circle
          className="m-ring"
          cx={16}
          cy={16}
          r={12}
          strokeDasharray={length}
          strokeDashoffset={length * (1 - percent / 100)}
        />
      </g>
      <text x={16} y={19.4} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="currentColor">
        {percent}
      </text>
    </svg>
  );
}

export function Switch(props: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      className="m-switch"
      onClick={() => props.onChange(!props.on)}
    />
  );
}

/** Long text shows its first lines, and the rest on a tap. It measures, so the button is there only when something is hidden, at any width. */
export function Long({ className = "", lines, children }: { className?: string; lines: number; children: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const [watch] = useState(() => (el: HTMLElement | null) => {
    if (!el) return;
    const look = () => el.classList.contains("m-clamp") && el.clientHeight > 0 && setCut(el.scrollHeight > el.clientHeight + 2);
    look();
    const size = new ResizeObserver(look);
    size.observe(el);
    return () => size.disconnect();
  });
  return (
    <>
      <p ref={watch} className={`m-long ${className}${open ? "" : " m-clamp"}`} style={{ WebkitLineClamp: lines }}>
        {children}
      </p>
      {cut ? (
        <button type="button" className="m-rest" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </button>
      ) : null}
    </>
  );
}

/** The first rows of a long list, and a button for the others. */
export function Rows<T>({ all, first, row }: { all: ReadonlyArray<T>; first: number; row: (x: T, i: number) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ul className="m-lines">{(open ? all : all.slice(0, first)).map(row)}</ul>
      {all.length > first ? (
        <button type="button" className="m-rest" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : `Show all ${all.length}`}
        </button>
      ) : null}
    </>
  );
}

/** Puts text on the clipboard, and says whether that worked. */
export function Copy({ text, name, main = false }: { text: string; name: string; main?: boolean }) {
  const [said, setSaid] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Copied");
    } catch {
      setSaid("That didn't work. Try again.");
    }
    setTimeout(() => setSaid(null), 2500);
  };
  return (
    <button type="button" className={main ? "m-btn main" : "m-btn"} onClick={() => void copy()}>
      <span aria-live="polite">{said ?? name}</span>
    </button>
  );
}
