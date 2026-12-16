// The card while code runs the checks: which one is on, how far it is, and for how long already. No AI works then.
import { CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";

import type { CheckStep } from "./types";
import { useMountEffect } from "./useMountEffect";

const NAMES: Record<string, string> = {
  lint: "Code style",
  types: "Types fit together",
  build: "It builds",
  test: "The project's own tests",
  "harsh tests": "Harsh tests by another AI",
};

/** "under a minute", "4 min": whole minutes, so that it reads as calm as it is. */
export function soFar(since: string, now: number): string {
  const min = Math.floor((now - Date.parse(since)) / 60000);
  return min >= 120 ? `${Math.floor(min / 60)} hours` : min >= 1 ? `${min} min` : "under a minute";
}

/** The time now, again every ten seconds. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useMountEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  });
  return now;
}

export function Checking({ since, checks }: { since: string; checks: ReadonlyArray<CheckStep> }) {
  const now = useNow();
  return (
    <section className="m-card m-rise" aria-label="Checks">
      <p style={{ fontWeight: 600 }}>Testing the finished work</p>
      <p className="m-sub">Running for {soFar(since, now)}. No AI is needed for this.</p>
      <div className="m-checks">
        {checks.map((c) => (
          <div key={c.name} className="m-check" data-state={c.state}>
            {c.state === "ok" ? <CheckIcon /> : c.state === "bad" ? <XIcon /> : <i />}
            <span>{NAMES[c.name] ?? c.name}</span>
            <small>{c.state === "ok" ? "Passed" : c.state === "bad" ? "Needs fixing" : c.state === "wait" ? "Next" : c.percent ? `${c.percent}%` : "Running"}</small>
            {c.state === "now" ? (
              <div className="track">
                <b style={c.percent ? { scale: `${c.percent / 100} 1` } : undefined} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
