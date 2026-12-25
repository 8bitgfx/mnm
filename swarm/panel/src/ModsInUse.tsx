// The mods that this job uses, on the main screen: each with its own screen, live, or with what it last said. The agents read the same numbers.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Group } from "./Choices";
import { inUse } from "./modlist";
import { One, Stand } from "./Mods";
import { ModScreen } from "./ModScreen";
import { useInspectorData } from "./store";

const MOST = 3;

export function ModsInUse({ runId }: { runId: string | null }) {
  const mods = useInspectorData((s) => s.mods);
  const [open, setOpen] = useState<string | null>(null);
  // Nothing has to tick: the list comes in again with every report of a mod.
  const used = inUse(mods, runId, Date.now()).slice(0, MOST), shown = mods?.find((m) => m.id === open);
  if (!used.length && !shown) return null;
  return (
    <>
      {used.length ? <Group name="In use" /> : null}
      <div className="m-inuse">
        {used.map((m) => (
          <div key={m.id} className="m-list m-mod-frame">
            <button type="button" className="m-row" aria-label={`Open ${m.name}`} onClick={() => setOpen(m.id)}>
              <span className="grow">
                {m.name}
                <Stand mod={m} />
              </span>
              <ChevronRightIcon className="chev" />
            </button>
            {/* A button in there opens the mod, where it asks what has to be asked. */}
            {m.panel ? <ModScreen key={m.version} mod={m} onAct={() => setOpen(m.id)} /> : null}
          </div>
        ))}
      </div>
      {shown ? <One key={shown.id} mod={shown} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
