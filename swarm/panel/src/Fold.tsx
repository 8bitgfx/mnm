import { useState, type ReactNode } from "react";

/** A closed card with a name and a short count. Its content is only made while it is open. */
export function Fold({ name, count, start = false, children }: { name: string; count: string; start?: boolean; children: () => ReactNode }) {
  const [on, setOn] = useState(start);
  return (
    <details className="m-more card" open={on} onToggle={(e) => setOn(e.currentTarget.open)}>
      <summary>
        {name} <span>{count}</span>
      </summary>
      {on ? children() : null}
    </details>
  );
}
