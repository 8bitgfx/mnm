// Two jobs to start with. Tapping one fills the box and sends nothing.
import { HammerIcon, LightbulbIcon } from "lucide-react";

import { MODES } from "./options";
import { refill } from "./refill";
import { EXAMPLES } from "./tour";

export function Examples() {
  return (
    <div className="m-list">
      {EXAMPLES.map((x) => (
        <button
          key={x.mode}
          type="button"
          className="m-row"
          onClick={(e) => refill(e.currentTarget, x.text, x.mode)}
        >
          {x.mode === "plan" ? <LightbulbIcon className="lead" /> : <HammerIcon className="lead" />}
          <span className="grow">
            <small>{MODES.find((m) => m.value === x.mode)?.name}</small>
            {x.text}
          </span>
        </button>
      ))}
    </div>
  );
}
