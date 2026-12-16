// The settings that count for every run. They are saved on the server, in swarm.json.
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { modelName } from "./brands";
import { Group, Name, Reasoning, Segment, Steps } from "./Choices";
import { useHost } from "./host";
import { about, allows, FREE_INFO, isOff, matches, MODE_INFO, modeOf, MODES, plainList, providerOf, providersInfo, REVIEWERS_INFO, slug, switchModel, toggleModel, SIMPLE_INFO, UPDATE_INFO, type Info } from "./options";
import { Improve } from "./Improve";
import { Rules } from "./Rules";
import { type DeepPartial, useSave } from "./save";
import { useInspectorData, useInspectorUi } from "./store";
import { Share } from "./Share";
import { reviewersNow, reviewersPicked, usableModels } from "./tour";
import type { ModelsResponse, SwarmConfig } from "./types";
import { AiLogo, Gauge, Switch } from "./ui";
import { Version } from "./Version";

const ROLES = [
  { id: "council", name: "Council" },
  { id: "reviewer", name: "Reviewers" },
  { id: "manager", name: "Managers" },
  { id: "worker", name: "Workers" },
  { id: "explainer", name: "Explainer" },
] as const;
const ROLES_INFO: Info = {
  text: "Which models may do which job. For each task MnM picks the best one by benchmarks, price, speed and what you have left.",
  choices: [
    ["Council", "The Lead, who plans the work and settles the answer."],
    ["Reviewers", REVIEWERS_INFO.text],
    ["Managers", "The Questioner, the Scout and the Dispatcher. In a build also those who split parts into tasks, check them, write the hidden tests, try to beat a score and take over a failed task."],
    ["Workers", "Do the tasks, and fix what the checks and the reviewers find."],
    ["Explainer", "Says the outcome in plain words. Pick nobody and MnM takes a model on your own computer when one is on, or else a cheap worker."],
  ],
};

export function EveryRun({ models, config, onChooseProject }: { models: ModelsResponse; config: SwarmConfig; onChooseProject: () => void }) {
  const { usage, current } = useHost();
  const project = useInspectorUi((s) => s.project) ?? current;
  const first = useInspectorData((s) => s.firstRun);
  const [role, setRole] = useState<string | null>(null);
  const [company, setCompany] = useState<string | null>(null);
  const { save, failed } = useSave(config);

  // On in T3, and not switched off here.
  const listed = models.providers.filter((p) => p.enabled || p.id in config.providers);
  const on = new Set(listed.filter((p) => config.providers[p.id] !== false).map((p) => p.id));
  const usable = usableModels(models, config);
  const slugs = usable.map((m) => slug(m.id));
  const reviewers = reviewersNow(config, usable);

  return (
    <>
      {failed ? (
        <p role="alert" className="m-err stay">
          That change wasn't saved. Try again.
        </p>
      ) : null}
      <Group name="Default mode" info={MODE_INFO} />
      <Segment label="Default mode" choices={MODES} at={MODES.findIndex((m) => m.value === modeOf({}, config))} onPick={(mode) => save({ mode })} />

      <Reasoning effort={config.effort} onPick={(effort) => save({ effort })} />

      <Group name="Providers" info={providersInfo(config.quotaFloor)} />
      <div className="m-list">
        {listed.map((p) => {
          const theirs = models.models.filter((m) => providerOf(m) === p.id);
          const active = theirs.filter((m) => !isOff(config, m.id));
          const open = company === p.id && on.has(p.id);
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
                    {on.has(p.id) && theirs.length ? (
                      <small>
                        {active.length === theirs.length
                          ? `${theirs.length} ${theirs.length === 1 ? "model" : "models"}`
                          : `${active.length} of ${theirs.length} models on`}
                      </small>
                    ) : null}
                  </span>
                  {on.has(p.id) && theirs.length ? <ChevronRightIcon className="chev" /> : null}
                </button>
                {p.quota ? <Gauge percent={Math.round(p.quota.left)} /> : null}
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

      <Group name="Models per role" info={ROLES_INFO} />
      <div className="m-list">
        {ROLES.map((r) => {
          const auto = r.id === "explainer"; // with nobody picked, MnM chooses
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
                  {allowed.length ? null : <small>{auto ? "MnM picks" : "Nobody who is on may do this"}</small>}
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
                          // Research reads these too, and only knows plain names.
                          save({ roles: { [r.id]: r.id === "reviewer" ? plainList(next, slugs) : next } });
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
              {r.id === "reviewer" && first && !reviewersPicked(first, config) && reviewers.length ? (
                <div className="m-row m-keyrow">
                  <small>
                    {first.set.includes("roles.reviewer") ? "Research needs each model by its own name, and this list has patterns in it." : "You haven't picked these yet. They follow the council, and research doesn't ask them."}
                  </small>
                  <button type="button" className="m-done" onClick={() => save({ roles: { reviewer: reviewers } })}>
                    Use these for research too
                  </button>
                </div>
              ) : null}
            </Fragment>
          );
        })}
      </div>

      <Steps config={config} onChange={(next) => save(next as DeepPartial<SwarmConfig>)} />

      <Rules onChooseProject={onChooseProject} />

      <Group name="More" />
      <div className="m-list">
        <div className="m-row">
          <div className="grow">
            <Name name="Explain it simply" info={SIMPLE_INFO} />
            <small>Like you're 14: short, and no jargon</small>
          </div>
          <Switch on={config.simple !== false} label="Explain it simply" onChange={(simple) => save({ simple })} />
        </div>
        <div className="m-row">
          <div className="grow">
            <Name name="Parallel workers" info={{ text: "How many workers each manager runs at once. More is faster, and uses up your limits sooner." }} />
          </div>
          <b style={{ fontWeight: 600 }}>{config.workers}</b>
          <span className="m-step">
            <button
              type="button"
              aria-label="Fewer workers"
              disabled={config.workers <= 1}
              onClick={() => save({ workers: config.workers - 1 })}
            >
              −
            </button>
            <button
              type="button"
              aria-label="More workers"
              disabled={config.workers >= 12}
              onClick={() => save({ workers: config.workers + 1 })}
            >
              +
            </button>
          </span>
        </div>
        <div className="m-row">
          <div className="grow">
            <Name name="Free models" info={FREE_INFO} />
            <small>May train on your code</small>
          </div>
          <Switch
            on={config.freeModels}
            label="Free models"
            onChange={(freeModels) => save({ freeModels })}
          />
        </div>
        <div className="m-row">
          <div className="grow">
            <Name name="Update MnM by itself" info={UPDATE_INFO} />
          </div>
          <Switch
            on={config.autoUpdate !== false}
            label="Update MnM by itself"
            onChange={(autoUpdate) => save({ autoUpdate })}
          />
        </div>
        <Version />
        <Share key={project} project={project} onChooseProject={onChooseProject} />
      </div>

      <Improve mode={config.contribute ?? "off"} onMode={(contribute) => save({ contribute })} />
    </>
  );
}
