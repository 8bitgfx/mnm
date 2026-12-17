// Two jobs to start with. Tapping one puts it in the user's chat and sends nothing.
import { HammerIcon, LightbulbIcon } from "lucide-react";

import { ToChat } from "./ToChat";
import { EXAMPLES } from "./tour";

const NAME = { plan: "Ask", build: "Build" };

export function Examples() {
  return (
    <div className="m-list">
      {EXAMPLES.map((x) => (
        <ToChat key={x.mode} className="m-row" text={x.text} mode={x.mode}>
          {x.mode === "plan" ? <LightbulbIcon className="lead" /> : <HammerIcon className="lead" />}
          <span className="grow">
            <small>{NAME[x.mode]}</small>
            {x.text}
          </span>
        </ToChat>
      ))}
    </div>
  );
}
