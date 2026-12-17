// The confetti when a job ends well while you look: one burst out of the ring, in the colours of the AIs that did it. Plays once, then is gone.
import { useEffect, useRef } from "react";

import { useInspectorData } from "./store";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const LONG = 1500;

type Bit = { x: number; y: number; vx: number; vy: number; turn: number; spin: number; w: number; h: number; color: string };

/** Pieces that fly out of the middle, mostly upwards, and fall. Sizes in CSS pixels; `seed` keeps tests steady. */
export function burst(width: number, height: number, colors: ReadonlyArray<string>, count = 90, seed = Math.random): Bit[] {
  const size = Math.min(width, height);
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (seed() - 0.5) * Math.PI * 1.5, speed = size * (0.9 + seed() * 1.1);
    return {
      x: width / 2,
      y: height / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      turn: seed() * Math.PI,
      spin: (seed() - 0.5) * 14,
      w: 4 + seed() * 3,
      h: 7 + seed() * 4,
      color: colors[i % colors.length] ?? "#888",
    };
  });
}

/** Drawn over the stage. `colors` are the AIs of this job. */
export function Party({ runId, colors, on }: { runId: string | null; colors: ReadonlyArray<string>; on: boolean }) {
  const party = useInspectorData((s) => s.party);
  const setParty = useInspectorData((s) => s.setParty);
  const canvas = useRef<HTMLCanvasElement>(null);
  const play = party !== null && party.run === runId && on && !still();
  const key = play ? party.n : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one burst for each ending, drawn frame by frame
  useEffect(() => {
    const el = canvas.current, pen = el?.getContext("2d");
    if (key === null || !el || !pen) return;
    const { width, height } = el.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    el.width = width * dpr;
    el.height = height * dpr;
    const green = getComputedStyle(el).getPropertyValue("--m-green").trim() || "#3fb950";
    const bits = burst(width, height, [...colors, green]);
    let frame = 0, last = performance.now();
    const from = last;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000), age = (now - from) / LONG;
      last = now;
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.clearRect(0, 0, width, height);
      if (age >= 1) {
        setParty(null);
        return;
      }
      pen.globalAlpha = age < 0.65 ? 1 : 1 - (age - 0.65) / 0.35;
      for (const b of bits) {
        b.vx *= 1 - 2.2 * dt;
        b.vy = b.vy * (1 - 2.2 * dt) + height * 2.4 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.turn += b.spin * dt;
        pen.save();
        pen.translate(b.x, b.y);
        pen.rotate(b.turn);
        // Turning over in the air: the piece looks thinner, then wide again.
        pen.scale(1, Math.cos(b.turn * 1.7));
        pen.fillStyle = b.color;
        pen.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        pen.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
    // The colours may change while it flies; that doesn't start it again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return key === null ? null : <canvas ref={canvas} className="m-party" aria-hidden />;
}
