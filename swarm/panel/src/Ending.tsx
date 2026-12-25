// Settings, "When a job ends": what MnM writes then, and how the panel says so. The last three are kept in this window, not on the server.
import { useState } from "react";

import { allowNotify, notifyBlocked } from "./celebrate";
import { Toggle } from "./Choices";
import { Fold } from "./Fold";
import { SHOW_INFO, SIMPLE_INFO } from "./options";
import type { DeepPartial } from "./save";
import { useInspectorUi } from "./store";
import type { SwarmConfig } from "./types";

export function Ending({ config, save }: { config: SwarmConfig; save: (change: DeepPartial<SwarmConfig>) => void }) {
  const finish = useInspectorUi((s) => s.finish);
  const setFinish = useInspectorUi((s) => s.setFinish);
  const [blocked, setBlocked] = useState(notifyBlocked);
  const simple = config.simple !== false, report = config.showAndTell !== false, all = [simple, report, finish.confetti, finish.sound, finish.notify];
  return (
    <Fold name="When a job ends" count={finish.notify && blocked ? "Notifications are blocked" : `${all.filter(Boolean).length} of ${all.length} on`}>
      {() => (
        <div className="m-list">
          <Toggle name="Explain it simply" info={SIMPLE_INFO} on={simple} onChange={(v) => save({ simple: v })} />
          <Toggle name="Show & Tell" info={SHOW_INFO} note="A report in pictures: what changed, and why" on={report} onChange={(showAndTell) => save({ showAndTell })} />
          <Toggle name="Confetti" on={finish.confetti} onChange={(confetti) => setFinish({ confetti })} />
          <Toggle name="Chime" on={finish.sound} onChange={(sound) => setFinish({ sound })} />
          <Toggle
            name="Notification"
            note={finish.notify && blocked ? "Not allowed in this window" : undefined}
            on={finish.notify}
            onChange={(notify) => {
              setFinish({ notify });
              if (notify) void allowNotify().then((ok) => setBlocked(!ok && notifyBlocked()));
            }}
          />
        </div>
      )}
    </Fold>
  );
}
