// One place for every setting. What is different for one job is said in the chat that starts it.
import { ChevronRightIcon } from "lucide-react";

import { EveryRun } from "./EveryRun";
import { useHost } from "./host";
import { refreshFirstRun, refreshModels } from "./live";
import { Sheet } from "./Sheet";
import { useInspectorData, useInspectorUi } from "./store";
import { Switch } from "./ui";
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
      <EveryRun models={models} config={config} onChooseProject={onChooseProject} />
      {known ? (
        <div className="m-list after">
          <button type="button" className="m-row" onClick={onSetup}>
            <span className="grow">
              {halfway ? "Finish setting up" : "Set up again"}
              <small>The few choices that matter most, one by one</small>
            </span>
            <ChevronRightIcon className="chev" />
          </button>
        </div>
      ) : null}

      <div className="m-list after">
        <div className="m-row">
          <span className="grow">
            Only this chat's jobs
            <small>Tabs and history show the project of the chat on screen</small>
          </span>
          <Switch on={perChat} label="Only this chat's jobs" onChange={setPerChat} />
        </div>
      </div>
      {version ? <p className="m-when">MnM {version}</p> : null}
    </Sheet>
  );
}
