// One place for every setting: those for every run, and what is different about the next one.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Group, Segment } from "./Choices";
import { EveryRun } from "./EveryRun";
import { useHost } from "./host";
import { History } from "./History";
import { refreshFirstRun, refreshModels } from "./live";
import { NextRun } from "./NextRun";
import { Sheet } from "./Sheet";
import { useInspectorData, useInspectorUi } from "./store";
import { useMountEffect } from "./useMountEffect";

export type Scope = "every" | "next";
const SCOPES: ReadonlyArray<{ name: string; value: Scope }> = [
  { name: "Every run", value: "every" },
  { name: "Next run only", value: "next" },
];

export function Settings({ first, onClose, onSetup, onChooseProject }: { first: Scope; onClose: () => void; onSetup: () => void; onChooseProject: () => void }) {
  const [scope, setScope] = useState(first);
  const models = useInspectorData((s) => s.models);
  const config = useInspectorData((s) => s.config);
  const runs = useInspectorData((s) => s.runs);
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
      <Segment label="What these settings count for" choices={SCOPES} at={SCOPES.findIndex((s) => s.value === scope)} onPick={setScope} />
      {scope === "next" ? <NextRun models={models} config={config} /> : <EveryRun models={models} config={config} onChooseProject={onChooseProject} />}
      {scope === "every" && known ? (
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

      {scope === "every" && runs.length ? (
        <>
          <Group name="Earlier jobs" />
          <History onPick={onClose} />
        </>
      ) : null}
      {version ? <p className="m-when">MnM {version}</p> : null}
    </Sheet>
  );
}
