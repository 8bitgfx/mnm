// The mods that this job uses, on the main screen: one row each with what it says now. A tap unfolds its own screen, live, and that stays as the user left it. The agents read the same numbers.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Group } from "./Choices";
import { inUse } from "./modlist";
import { ModIcon } from "./ModParts";
import { One, Stand } from "./Mods";
import { ModScreen } from "./ModScreen";
import { useInspectorData, useInspectorUi } from "./store";

const MOST = 3;

export function ModsInUse({ runId }: { runId: string | null }) {
  const mods = useInspectorData((s) => s.mods);
  const screens = useInspectorUi((s) => s.screens);
  const showScreen = useInspectorUi((s) => s.showScreen);
  const [open, setOpen] = useState<string | null>(null);
  // Nothing has to tick: the list comes in again with every report of a mod.
  const used = inUse(mods, runId, Date.now()).slice(0, MOST), shown = mods?.find((m) => m.id === open);
  if (!used.length && !shown) return null;
  return (
    <>
      {used.length ? (
        <>
          <Group name="In use" />
          <div className="m-list m-inuse">
            {used.map((m) => {
              const here = m.panel && screens.includes(m.id);
              return (
                <div key={m.id} className="m-mod-entry">
                  {/* Without a screen of its own there is nothing to unfold, so a tap opens the mod. */}
                  <button type="button" className="m-row" aria-expanded={m.panel ? here : undefined} aria-label={`${m.panel ? (here ? "Hide the screen of" : "Show the screen of") : "Open"} ${m.name}`} onClick={() => (m.panel ? showScreen(m.id, !here) : setOpen(m.id))}>
                    <ModIcon mod={m} />
                    <span className="grow">
                      <span className="m-one">{m.name}</span>
                      <Stand mod={m} />
                    </span>
                    <ChevronRightIcon className="chev" />
                  </button>
                  {here ? (
                    <>
                      {/* A button in there opens the mod, where it asks what has to be asked. */}
                      <ModScreen key={m.version} mod={m} onAct={() => setOpen(m.id)} />
                      <button type="button" className="m-link tight" aria-label={`Open ${m.name}`} onClick={() => setOpen(m.id)}>
                        Open this mod
                      </button>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      ) : null}
      {shown ? <One key={shown.id} mod={shown} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
