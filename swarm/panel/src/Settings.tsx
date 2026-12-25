// One place for every setting: speed and AIs open, the rest one line each in three groups. What is different for one job is said in the chat that starts it.
import { ChevronRightIcon } from "lucide-react";

import { Segment } from "./Choices";
import { EveryRun } from "./EveryRun";
import { Fold } from "./Fold";
import { useHost } from "./host";
import { refreshFirstRun, refreshModels } from "./live";
import { Waiting } from "./More";
import { CONTRIBUTE, PROBLEMS } from "./options";
import { waitingFor } from "./reports";
import { SCOPES } from "./scope";
import { Sheet } from "./Sheet";
import { useInspectorData, useInspectorUi } from "./store";
import { useMountEffect } from "./useMountEffect";
import { Work } from "./Work";

export function Settings({ onClose, onSetup, onProblems, onChooseProject }: { onClose: () => void; onSetup: () => void; onProblems: () => void; onChooseProject: () => void }) {
  const models = useInspectorData((s) => s.models);
  const config = useInspectorData((s) => s.config);
  const scope = useInspectorUi((s) => s.scope);
  const setScope = useInspectorUi((s) => s.setScope);
  const at = SCOPES.findIndex((s) => s.value === scope);
  const down = useInspectorData((s) => s.server === "down");
  const waking = useInspectorData((s) => s.waking);
  const version = useInspectorData((s) => s.version);
  const halfway = useInspectorUi((s) => s.tour === "later" && s.tourAt !== null);
  const known = useInspectorData((s) => s.firstRun !== null);
  const waits = useInspectorData((s) => waitingFor(s.reports, s.config?.contribute ?? "off"));
  const { wake } = useHost();
  // What is left changes while you work.
  useMountEffect(() => {
    void refreshModels().catch(() => {});
    void refreshFirstRun().catch(() => {});
  });

  if (!models || !config) {
    return (
      <Sheet title="Settings" onClose={onClose}>
        <p className="m-when">{waking ? "Starting MnM…" : down ? "MnM isn't reachable yet. Settings open as soon as it connects." : "One moment, looking at your AIs."}</p>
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
      {down ? (
        <p role="status" className="m-note">
          Reconnecting to MnM — changes save once it is back.
        </p>
      ) : null}
      <EveryRun
        models={models}
        config={config}
        onChooseProject={onChooseProject}
        panel={
          <Fold name="Tabs and history show" count={SCOPES[at]?.name}>
            {() => (
              <>
                <Segment label="Tabs and history show" choices={SCOPES.map((s) => ({ name: s.name, value: s.value }))} at={at} onPick={setScope} />
                <p className="m-note">{SCOPES[at]?.says}</p>
              </>
            )}
          </Fold>
        }
        mnm={
          <>
            <button type="button" className="m-row" onClick={onProblems}>
              <span className="grow">{PROBLEMS}</span>
              {waits ? <Waiting n={waits} /> : <small>{CONTRIBUTE.find((c) => c.value === (config.contribute ?? "off"))?.name}</small>}
              <ChevronRightIcon className="chev" />
            </button>
            <Work config={config} onChooseProject={onChooseProject} />
          </>
        }
        more={
          known ? (
            <button type="button" className="m-row" onClick={onSetup}>
              <span className="grow">{halfway ? "Finish setting up" : "Set up again"}</span>
              <ChevronRightIcon className="chev" />
            </button>
          ) : null
        }
      />
      {version ? <p className="m-when">MnM {version}</p> : null}
    </Sheet>
  );
}
