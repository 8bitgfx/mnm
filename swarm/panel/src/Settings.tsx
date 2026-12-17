// One place for every setting. What is different for one job is said in the chat that starts it.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { allowNotify, notifyBlocked } from "./celebrate";
import { Group, Toggle } from "./Choices";
import { EveryRun } from "./EveryRun";
import { useHost } from "./host";
import { refreshFirstRun, refreshModels } from "./live";
import { Sheet } from "./Sheet";
import { useInspectorData, useInspectorUi } from "./store";
import { useMountEffect } from "./useMountEffect";

export function Settings({ onClose, onSetup, onChooseProject }: { onClose: () => void; onSetup: () => void; onChooseProject: () => void }) {
  const models = useInspectorData((s) => s.models);
  const config = useInspectorData((s) => s.config);
  const perChat = useInspectorUi((s) => s.perChat);
  const setPerChat = useInspectorUi((s) => s.setPerChat);
  const down = useInspectorData((s) => s.server === "down");
  const waking = useInspectorData((s) => s.waking);
  const version = useInspectorData((s) => s.version);
  const halfway = useInspectorUi((s) => s.tour === "later" && s.tourAt !== null);
  const known = useInspectorData((s) => s.firstRun !== null);
  const { wake } = useHost();
  // What is left changes while you work.
  useMountEffect(() => {
    void refreshModels().catch(() => {});
    void refreshFirstRun().catch(() => {});
  });

  if (!models || !config) {
    return (
      <Sheet title="Settings" onClose={onClose}>
        <p className="m-when">{waking ? "Starting MnM…" : down ? "MnM isn't running, so there is nothing to change yet." : "One moment, looking at your AIs."}</p>
        {down && !waking && wake ? (
          <button type="button" className="m-link" onClick={wake}>
            Start MnM
          </button>
        ) : null}
      </Sheet>
    );
  }

  return (
    <Sheet title="Settings" full onClose={onClose}>
      <EveryRun
        models={models}
        config={config}
        onChooseProject={onChooseProject}
        after={<Finish />}
        more={
          known ? (
            <button type="button" className="m-row" onClick={onSetup}>
              <span className="grow">{halfway ? "Finish setting up" : "Set up again"}</span>
              <ChevronRightIcon className="chev" />
            </button>
          ) : null
        }
      />
      <div className="m-list after">
        <Toggle name="Only this chat's jobs" note="Tabs and history show the project of the chat on screen" on={perChat} onChange={setPerChat} />
      </div>
      {version ? <p className="m-when">MnM {version}</p> : null}
    </Sheet>
  );
}

/** What happens when a job ends while the panel is open. Kept in this window, not on the server. */
function Finish() {
  const finish = useInspectorUi((s) => s.finish);
  const setFinish = useInspectorUi((s) => s.setFinish);
  const [blocked, setBlocked] = useState(notifyBlocked);
  return (
    <>
      <Group name="When a job ends" />
      <div className="m-list">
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
    </>
  );
}
