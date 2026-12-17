// The progress in the middle of the stage: one piece of the ring for each step, filled as it gets done. Drawn in a 100 by 100 box.

import type { Milestone, Progress } from "./milestones";
import { Mark, Scan } from "./ui";

const WIDTH = 2.2;
/** Past this many steps the pieces would be crumbs: one bar that fills instead. */
const MOST = 48;

const point = (R: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(50 + R * Math.cos(a)).toFixed(3)} ${(50 + R * Math.sin(a)).toFixed(3)}`;
};
const arc = (R: number, from: number, to: number) => `M${point(R, from)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${point(R, to)}`;

/**
 * Steps that are done, of those that are known. No percentage: nobody knows how long research takes. You can count the
 * pieces: what is done is filled, the step at work now glows softly, one that failed is red.
 */
export function Dial({ steps, value, counted, testing, size }: { steps: ReadonlyArray<Milestone>; value: Progress; counted: boolean; testing: boolean; size: number }) {
  const R = size - WIDTH / 2;
  const n = counted ? steps.length : 0;
  const gap = n > 24 ? 1.6 : n > 12 ? 2.5 : n > 1 ? 4 : 0, each = n ? 360 / n : 360;
  // It fills from the top like any ring: what is done first, then what failed, what goes on now, and what is still to do.
  const order = { done: 0, failed: 1, now: 2, todo: 3 } as const;
  const sorted = steps.toSorted((a, b) => order[a.state] - order[b.state]);
  return (
    <g className="m-dial" strokeWidth={WIDTH}>
      {n > MOST || n === 0 ? (
        <>
          <circle className="m-seg" cx={50} cy={50} r={R} />
          {n ? <path className="m-seg" data-state="done" d={arc(R, 0, Math.min(359.99, (value.done / n) * 360))} opacity={value.done ? 1 : 0} /> : null}
        </>
      ) : (
        sorted.map((s, i) => <path key={i} className="m-seg" data-state={s.state} d={arc(R, i * each + gap / 2, (i + 1) * each - gap / 2)} />)
      )}
      {testing ? <Scan /> : null}
      <Mark on={!counted} />
      {counted ? (
        <text className="m-total" x={50} y={52}>
          {value.done}
          <tspan className="m-of">/{value.total}</tspan>
          <tspan className="m-steps" x={50} dy={6}>
            steps
          </tspan>
        </text>
      ) : null}
    </g>
  );
}
