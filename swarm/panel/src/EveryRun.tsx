// The settings that count for every run, saved on the server in swarm.json. Speed and AIs on top; under them one line for each other thing, in groups, and what it holds after a tap.
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";

import { modelName } from "./brands";
import { Group, Name, Reasoning, Steps, Toggle } from "./Choices";
import { Faster } from "./Faster";
import { ContextTab } from "./ContextTab";
import { Ending } from "./Ending";
import { Fold } from "./Fold";
import { useHost } from "./host";
import { about, allows, FREE_INFO, isOff, PARTS, picksNote, providerOf, providersInfo, REVIEWERS_INFO, slug, switchModel, toggleModel, UPDATE_INFO, type Info } from "./options";
import { PUSHES } from "../../mnm/agents/pushes.mjs";
import { Pushes } from "./Pushes";
import { Rules } from "./Rules";
import { type DeepPartial, useSave } from "./save";
import { useInspectorUi } from "./store";
import { Scores } from "./Scores";
import { Share } from "./Share";
import { usableModels } from "./tour";
import type { ModelsResponse, SwarmConfig } from "./types";
import { AiLogo, Gauge, Switch } from "./ui";
import { Version } from "./Version";

const ROLES = [
  { id: "council", name: "Council", says: "Plans and decides" },
  { id: "reviewer", name: "Checker", says: "Tests and reviews the work" },
  { id: "manager", name: "Strong workers", says: "Harder tasks, repairs and the Questioner" },
  { id: "worker", name: "Workers", says: "Do the work" },
  { id: "explainer", name: "Explainer", says: "Says the outcome in plain words" },
  { id: "wildcard", name: "Wildcard", says: "Proposes the bold alternative" },
] as const;
const ROLES_INFO: Info = {
  text: "Which models may do which job. MnM picks the best of them for each task.",
  choices: [
    ["Council", "The Lead: plans and settles the answer."],
    ["Checker", REVIEWERS_INFO.text],
    ["Strong workers", "The Questioner, and in a build the harder tasks and the repairs."],
    ["Workers", "The Dispatcher and the Helpers, and in a build the easy tasks."],
    ["Explainer", "Says the outcome in plain words. Nobody picked: MnM chooses."],
    ["Wildcard", "Proposes a bold alternative to the safe plan. Nobody picked: MnM chooses."],
  ],
};

/**
 * `panel` and `mnm` are lines of the groups with those names, `more` comes at the end of More.
 * A new setting is one `Toggle` line in the fold it belongs to, or in More. Nothing new in the open part.
 */
export function EveryRun({ models, config, onChooseProject, panel, mnm, more }: { models: ModelsResponse; config: SwarmConfig; onChooseProject: () => void; panel?: ReactNode; mnm?: ReactNode; more?: ReactNode }) {
  const { usage, current } = useHost();
  const project = useInspectorUi((s) => s.project) ?? current;
  const [role, setRole] = useState<string | null>(null);
  const [company, setCompany] = useState<string | null>(null);
  const { save, failed } = useSave(config);

  // On in T3, and not switched off here.
  const listed = models.providers.filter((p) => p.enabled || p.id in config.providers);
  const on = new Set(listed.filter((p) => config.providers[p.id] !== false).map((p) => p.id));
  const usable = usableModels(models, config);
  const slugs = usable.map((m) => slug(m.id));

  return (
    <>
      {failed ? (
        <p role="alert" className="m-err stay">
          That change wasn't saved. Try again.
        </p>
      ) : null}
      <Reasoning effort={config.effort} onPick={(effort) => save({ effort })} />

      <Group name="AIs" info={providersInfo(config.quotaFloor)} />
      <div className="m-list">
        {listed.map((p) => {
          const theirs = models.models.filter((m) => providerOf(m) === p.id);
          const active = theirs.filter((m) => !isOff(config, m.id));
          const open = company === p.id && on.has(p.id);
          const count = on.has(p.id) && theirs.length
            ? active.length === theirs.length
              ? `${theirs.length} ${theirs.length === 1 ? "model" : "models"}`
              : `${active.length} of ${theirs.length} models on`
            : null;
          return (
            <Fragment key={p.id}>
              <div className="m-row">
                <button
                  type="button"
                  className="m-open"
                  aria-expanded={open}
                  disabled={!on.has(p.id) || !theirs.length}
                  onClick={() => setCompany(open ? null : p.id)}
                >
                  <AiLogo model={p.id} size={34} />
                  <span className="grow">
                    {p.name}
                    {p.note ? <small>{p.note}</small> : null}
                    {count ? <small>{count}</small> : null}
                  </span>
                  {on.has(p.id) && theirs.length ? <ChevronRightIcon className="chev" /> : null}
                </button>
                <span className="m-quota">{p.quota ? <Gauge percent={Math.round(p.quota.left)} /> : null}</span>
                <Switch
                  on={on.has(p.id)}
                  label={p.name ?? p.id}
                  onChange={(v) => save({ providers: { [p.id]: v } })}
                />
              </div>
              <div className="m-fold" data-open={open || undefined} inert={!open}>
                <div>
                  {theirs.map((m) => (
                    <div key={m.id} className="m-row">
                      <AiLogo model={m.id} size={26} />
                      <span className="grow">
                        {modelName(m.id)}
                        {about(m) ? <small>{about(m)}</small> : null}
                      </span>
                      <Switch
                        on={active.includes(m)}
                        label={modelName(m.id)}
                        onChange={(v) =>
                          save({ off: switchModel(config.off ?? [], models.models.map((x) => x.id), m.id, v) })
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </Fragment>
          );
        })}
        {usage ? (
          <div className="m-row">
            <span className="grow">
              See what's left everywhere
              <small>T3 asks if it may read the usage of {usage.names}</small>
            </span>
            <button type="button" className="m-done" onClick={usage.ask}>
              Set up
            </button>
          </div>
        ) : null}
      </div>

      <Group name="How the team works" />
      <div className="m-folder">
      <Rules onChooseProject={onChooseProject} />
      <Pushes list={config.pushes ?? PUSHES} onSave={(pushes) => save({ pushes })} />
      <Fold name="Steps" count={`${PARTS.filter((p) => p.get(config) !== false).length} of ${PARTS.length} on`}>
        {() => <Steps config={config} onChange={(next) => save(next as DeepPartial<SwarmConfig>)} />}
      </Fold>

      <Fold name="Models per role">
        {() => (
      <>
      <p className="m-note left">{ROLES_INFO.text}</p>
      <div className="m-list">
        {ROLES.map((r) => {
          const auto = r.id === "explainer" || r.id === "wildcard"; // with nobody picked, MnM chooses
          const list = config.roles[r.id] ?? (auto ? [] : config.roles.council);
          const allowed = usable.filter((m) => allows(list, m));
          const open = role === r.id;
          return (
            <Fragment key={r.id}>
              <button
                type="button"
                className="m-row"
                aria-expanded={open}
                onClick={() => setRole(open ? null : r.id)}
              >
                <span className="grow">
                  {r.name}
                  <small>{allowed.length ? r.says : auto ? `${r.says}. ${picksNote(r.id, usable)}` : "Nobody who is on may do this"}</small>
                </span>
                <span className="m-stack">
                  {allowed.slice(0, 4).map((m) => (
                    <AiLogo key={m.id} model={m.id} size={28} />
                  ))}
                </span>
                <ChevronRightIcon className="chev" />
              </button>
              <div className="m-fold" data-open={open || undefined} inert={!open}>
                <div>
                  {usable.map((m) => {
                    const yes = allowed.includes(m);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="checkbox"
                        aria-checked={yes}
                        className="m-row"
                        disabled={yes && allowed.length === 1 && !auto}
                        onClick={() => {
                          const next = toggleModel(list, slugs, slug(m.id), yes);
                          save({ roles: { [r.id]: next } });
                        }}
                      >
                        <AiLogo model={m.id} size={26} />
                        <span className="grow">
                          {modelName(m.id)}
                          {about(m) ? <small>{about(m)}</small> : null}
                        </span>
                        <CheckIcon className="m-tick" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>
      </>
        )}
      </Fold>

      <Fold name="Faster modes" count={Object.entries(config.speed?.providers ?? {}).some(([id, s]) => s !== "off" && on.has(id)) ? "On" : "Off"}>
        {() => <Faster providers={listed.filter((p) => on.has(p.id))} roles={ROLES} config={config} save={save} />}
      </Fold>

      <Fold name="Skills & MCPs">
        {() => (
          <ContextTab
            overrides={config.context ?? {}}
            onChange={(name, mode) => save({ context: { [name]: mode } })}
          />
        )}
      </Fold>

      </div>

      <Group name="This panel" />
      <div className="m-folder">
        <Ending config={config} save={save} />
        {panel}
      </div>

      <Group name="MnM itself" />
      <div className="m-folder">
      {mnm}
      <Fold name="More">
        {() => (
          <div className="m-list">
            <Toggle name="Free models" info={FREE_INFO} note="May train on your code" on={config.freeModels} onChange={(freeModels) => save({ freeModels })} />
            <div className="m-row">
              <div className="grow">
                <Name name="Workers at once" info={{ text: "Workers each part of a build runs at once. More is faster and uses your limits sooner." }} />
                <small>More is faster, and uses your limits sooner</small>
              </div>
              <b style={{ fontWeight: 600 }}>{config.workers}</b>
              <span className="m-step">
                <button type="button" aria-label="Fewer workers" disabled={config.workers <= 1} onClick={() => save({ workers: config.workers - 1 })}>
                  −
                </button>
                <button type="button" aria-label="More workers" disabled={config.workers >= 12} onClick={() => save({ workers: config.workers + 1 })}>
                  +
                </button>
              </span>
            </div>
            <Scores models={models} />
            <Share key={project} project={project} onChooseProject={onChooseProject} />
            <Toggle name="Update MnM by itself" info={UPDATE_INFO} on={config.autoUpdate !== false} onChange={(autoUpdate) => save({ autoUpdate })} />
            <Toggle name="Clear agents' old temp files" note="Copies and downloads that no chat used for a week. MnM's own always go" on={config.tidyAgents === true} onChange={(tidyAgents) => save({ tidyAgents })} />
            <Version />
            {more}
          </div>
        )}
      </Fold>
      </div>
    </>
  );
}
