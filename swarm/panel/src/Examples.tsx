// Two jobs to start with. Tapping one fills the box and sends nothing.
import { HammerIcon, LightbulbIcon } from "lucide-react";

import { change, MODES } from "./options";
import { useInspectorUi } from "./store";
import { EXAMPLES } from "./tour";

export function Examples() {
  const setGoal = useInspectorUi((s) => s.setGoal);
  const options = useInspectorUi((s) => s.options);
  const setOptions = useInspectorUi((s) => s.setOptions);
  return (
    <div className="m-list">
      {EXAMPLES.map((x) => (
        <button
          key={x.mode}
          type="button"
          className="m-row"
          onClick={(e) => {
            setGoal(x.text);
            setOptions(change(options, { mode: x.mode }));
            e.currentTarget.closest(".m-panel")?.querySelector<HTMLElement>(".m-box textarea")?.focus();
          }}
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
