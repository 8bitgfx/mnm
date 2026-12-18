// The progress in the middle of the stage: one piece of the ring for each step, filled as it gets done, and in words what is going on. Drawn in a 100 by 100 box.

import type { Milestone, Progress } from "./milestones";
import { Mark } from "./ui";

const WIDTH = 2.2;
/** Past this many steps the pieces would be crumbs: one bar that fills instead. */
const DOING: Record<Milestone["part"], string> = { plan: "Planning", build: "Building", check: "Checking" };

const point = (R: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(50 + R * Math.cos(a)).toFixed(3)} ${(50 + R * Math.sin(a)).toFixed(3)}`;
};
const arc = (R: number, from: number, to: number) => `M${point(R, from)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${point(R, to)}`;

/** What the run is doing now, in one word, for under the count. */
export function doingNow(steps: ReadonlyArray<Milestone>, mood: string): string {
  if (mood === "rest") return "Paused";
  const now = steps.find((s) => s.state === "now");
  if (now) return DOING[now.part];
  if (mood === "done") return steps.some((s) => s.state === "failed") ? "Ended" : "Finished";
  return steps.some((s) => s.state === "failed") ? "Stopped" : "";
}

/**
 * Steps that are done, of those that are known, as one ring. No percentage: nobody knows how long research takes.
 * In the middle only "4 of 12": the rest is in Details.
 */
export function Dial({ steps, value, counted, size }: { steps: ReadonlyArray<Milestone>; value: Progress; counted: boolean; size: number; mood?: string }) {
  const R = size - WIDTH / 2;
  const n = counted ? steps.length : 0;
  // One calm ring: a grey track and how much is done. The steps themselves are in Details.
  return (
    <g className="m-dial" strokeWidth={WIDTH}>
      <circle className="m-seg" cx={50} cy={50} r={R} />
      {n ? <path className="m-seg" data-state="done" d={arc(R, 0, Math.min(359.99, (value.done / n) * 360))} opacity={value.done ? 1 : 0} /> : null}
      <Mark on={!counted} />
      {counted ? (
        <text className="m-total" x={50} y={53}>
          {value.done}
          <tspan className="m-of"> of {value.total}</tspan>
        </text>
      ) : null}
    </g>
  );
}
