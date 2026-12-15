// The settings that count for every run. They are saved on the server, in swarm.json.
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { api } from "./api";
import { modelName } from "./brands";
import { Group, Name, Reasoning, Segment, Steps } from "./Choices";
import { useHost } from "./host";
import { Improve } from "./Improve";
import { refreshModels } from "./live";
import { isOff, matches, MODE_INFO, modeOf, MODES, providerOf, slug, switchModel, toggleModel, type Info } from "./options";
import { Rules } from "./Rules";
import { useInspectorData, useInspectorUi } from "./store";
import { Share } from "./Share";
import type { ModelsResponse, SwarmConfig } from "./types";
import { AiLogo, Gauge, Switch } from "./ui";

const ROLES = [
  { id: "council", name: "Council" },
  { id: "reviewer", name: "Reviewers" },
  { id: "manager", name: "Managers" },
  { id: "worker", name: "Workers" },
] as const;
const PROVIDERS_INFO: Info = { text: "What you have connected in T3 Code. The ring is the % of your limit that is left. Switch a provider off and MnM never uses it, or open it to switch off single models." };
const ROLES_INFO: Info = {
  text: "Which models may do which job. For each task MnM picks the best one by benchmarks, price, speed and what you have left.",
  choices: [
    ["Council", "Plans the work: the Lead, the Questioner and the Scout."],
    ["Reviewers", "Check the work: the Reviewer, the Referee and the Judge. MnM prefers one from another company than the AI that planned it, so keep two companies on. Agents that use MnM for research ask these too."],
    ["Managers", "Split a part into tasks and check it. They also ask the questions and write the hidden tests."],
    ["Workers", "Do the tasks."],
  ],
};

// Saves go out one at a time, so a slow one can't overwrite a newer one.
let queue: Promise<unknown> = Promise.resolve();
let unsaved = 0;

type DeepPartial<T> = T extends ReadonlyArray<unknown> ? T : T extends object ? { readonly [K in keyof T]?: DeepPartial<T[K]> } : T;
function mergeConfig<T>(old: T, change: DeepPartial<T>): T {
  if (Array.isArray(change) || change === null || typeof change !== "object") return change as T;
  const out = { ...old } as Record<string, unknown>;
  for (const [k, v] of Object.entries(change)) out[k] = mergeConfig(out[k], v as never);
  return out as T;
}

export function EveryRun({ models, config }: { models: ModelsResponse; config: SwarmConfig }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const setConfig = useInspectorData((s) => s.setConfig);
  const { usage, current } = useHost();
  const project = useInspectorUi((s) => s.project) ?? current;
  const [role, setRole] = useState<string | null>(null);
  const [company, setCompany] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const save = (partial: DeepPartial<SwarmConfig>) => {
    // Show it at once; the answer from the server has the last word.
    setConfig(mergeConfig<SwarmConfig>(config, partial));
    unsaved++;
    queue = queue.then(async () => {
      try {
        const saved = await api.saveConfig(base, partial);
        unsaved--;
        setFailed(false);
        // A newer tap is still on its way: don't flick back to this older state.
        if (unsaved) return;
        setConfig(saved);
        await refreshModels();
      } catch {
        unsaved--;
        setFailed(true);
        await refreshModels().catch(() => {});
      }
    });
  };

  // On in T3, and not switched off here.
  const listed = models.providers.filter((p) => p.enabled || p.id in config.providers);
  const on = new Set(listed.filter((p) => config.providers[p.id] !== false).map((p) => p.id));
  const usable = [
    ...new Map(
      models.models
        .filter((m) => on.has(providerOf(m)) && !isOff(config, m.id))
        .map((m) => [slug(m.id), m] as const),
    ).values(),
  ];
  const slugs = usable.map((m) => slug(m.id));

  return (
    <>
      {failed ? (
        <p role="alert" className="m-err">
          That change wasn't saved. Try again.
        </p>
      ) : null}
      <Group name="Default mode" info={MODE_INFO} />
      <Segment label="Default mode" choices={MODES} at={MODES.findIndex((m) => m.value === modeOf({}, config))} onPick={(mode) => save({ mode })} />

      <Reasoning effort={config.effort} onPick={(effort) => save({ effort })} />

      <Group name="Providers" info={PROVIDERS_INFO} />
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
                        {m.free ? <small>Free</small> : null}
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
          const list = config.roles[r.id] ?? config.roles.council;
          const allowed = usable.filter((m) =>
            list.some((p) => matches(p, slug(m.id)) || matches(p, m.id)),
          );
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
                        disabled={yes && allowed.length === 1}
                        onClick={() =>
                          save({ roles: { [r.id]: toggleModel(list, slugs, slug(m.id)) } })
                        }
                      >
                        <AiLogo model={m.id} size={26} />
                        <span className="grow">
                          {modelName(m.id)}
                          {m.free ? <small>Free</small> : null}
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

      <Steps config={config} onChange={(next) => save(next as DeepPartial<SwarmConfig>)} />

      <Rules />

      <Group name="More" />
      <div className="m-list">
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
            <Name name="Free models" info={{ text: "Models that cost nothing. Their makers may train on what you send, so switch this off for private code." }} />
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
            <Name name="Update MnM by itself" info={{ text: "When a new version of MnM passes its tests, it installs itself while no job is running. If it doesn't work, the version you have stays." }} />
          </div>
          <Switch
            on={config.autoUpdate !== false}
            label="Update MnM by itself"
            onChange={(autoUpdate) => save({ autoUpdate })}
          />
        </div>
        {project ? <Share key={project} project={project} /> : null}
      </div>

      <Improve mode={config.contribute ?? "off"} onMode={(contribute) => save({ contribute })} />
    </>
  );
}
