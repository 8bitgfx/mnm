import { CheckIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { Fragment, useState, type CSSProperties } from "react";

import { api } from "./api";
import { modelName } from "./brands";
import { useHost } from "./host";
import { loadActiveRun, refreshModels } from "./live";
import { useInspectorData, useInspectorUi } from "./store";
import type { RunOptions, SwarmConfig } from "./types";
import { Sheet } from "./Sheet";
import { AiLogo, Gauge, Switch } from "./ui";

const ROLES = [
  { id: "council", name: "Thinkers", about: "Plan and check the work" },
  { id: "manager", name: "Managers", about: "Split the work up" },
  { id: "worker", name: "Builders", about: "Write the code" },
] as const;

// One choice instead of five reasoning settings.
type Effort = SwarmConfig["effort"];
export const POWER: ReadonlyArray<readonly [string, Effort]> = [
  ["Fast", { council: "medium", manager: "low", worker: { easy: "low", medium: "low", hard: "medium" } }],
  ["Balanced", { council: "high", manager: "medium", worker: { easy: "low", medium: "medium", hard: "high" } }],
  ["Best", { council: "max", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } }],
];
export const sameEffort = (a: Effort, b: Effort) =>
  a.council === b.council &&
  a.manager === b.manager &&
  a.worker.easy === b.worker.easy &&
  a.worker.medium === b.worker.medium &&
  a.worker.hard === b.worker.hard;

export const slug = (id: string) => id.slice(id.indexOf(":") + 1);
export const matches = (pattern: string, model: string) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
    "i",
  ).test(model);

export const isOff = (config: SwarmConfig, id: string) =>
  (config.off ?? []).some((p) => matches(p, id) || matches(p, slug(id)));

/** The off list after switching one model of one provider. `ids` are all the models there are. */
export function switchModel(off: ReadonlyArray<string>, ids: ReadonlyArray<string>, id: string, on: boolean): string[] {
  if (!on) return [...new Set([...off, id])];
  const hit = (p: string, m: string) => matches(p, m) || matches(p, slug(m));
  // A pattern that covers more than this model keeps covering the others.
  return [...new Set(off.flatMap((p) => (hit(p, id) ? ids.filter((m) => m !== id && hit(p, m)) : [p])))];
}

/** The role's list after switching one model. Patterns for models that aren't here now are kept. */
export function toggleModel(
  list: ReadonlyArray<string>,
  models: ReadonlyArray<string>,
  model: string,
): string[] {
  if (!list.some((p) => matches(p, model))) return [...list, model];
  const next = list.flatMap((p) => {
    const hits = models.filter((m) => matches(p, m));
    return hits.includes(model) ? hits.filter((m) => m !== model) : [p];
  });
  return [...new Set(next)];
}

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

type Part = { name: string; about: string; get: (c: RunOptions | SwarmConfig) => boolean | undefined; set: (on: boolean) => RunOptions };
/** What the team does. Here for every job, and under Setup for one. */
export const PARTS: ReadonlyArray<Part> = [
  { name: "Ask me questions", about: "Off: the team decides for you", get: (c) => c.ask, set: (ask) => ({ ask }) },
  { name: "Debate the plan", about: "Others try to find holes in it", get: (c) => c.council?.debate, set: (debate) => ({ council: { debate } }) },
  { name: "Hidden tests", about: "Catch work that only looks done", get: (c) => c.harshTests, set: (harshTests) => ({ harshTests }) },
  { name: "Managers check their part", about: "And order one round of fixes", get: (c) => c.laneReview, set: (laneReview) => ({ laneReview }) },
  { name: "Beat the score", about: "When the goal is a number", get: (c) => c.improve, set: (improve) => ({ improve }) },
  { name: "Final review", about: "Fresh eyes look for mistakes", get: (c) => c.review, set: (review) => ({ review }) },
];

export const providerOf = (m: { id: string; provider?: string }) => m.provider ?? m.id.split(":")[0] ?? "";

export function Settings({ onClose }: { onClose: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const selectRun = useInspectorUi((s) => s.selectRun);
  const models = useInspectorData((s) => s.models);
  const config = useInspectorData((s) => s.config);
  const runs = useInspectorData((s) => s.runs);
  const setConfig = useInspectorData((s) => s.setConfig);
  const down = useInspectorData((s) => s.server === "down");
  const waking = useInspectorData((s) => s.waking);
  const version = useInspectorData((s) => s.version);
  const { wake } = useHost();
  const [role, setRole] = useState<string | null>(null);
  const [company, setCompany] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const save = (partial: DeepPartial<SwarmConfig>) => {
    // Show it at once; the answer from the server has the last word.
    if (config) setConfig(mergeConfig<SwarmConfig>(config, partial));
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
    <Sheet title="Settings" full onClose={onClose}>
      {failed ? (
        <p role="alert" className="m-err">
          That change wasn't saved. Try again.
        </p>
      ) : null}

      <h3 className="m-group" style={{ marginTop: 6 }}>
        Power
      </h3>
      <div
        className="m-seg"
        role="radiogroup"
        aria-label="Power"
        style={{ "--at": POWER.findIndex(([, e]) => sameEffort(config.effort, e)) } as CSSProperties}
      >
        {POWER.map(([name, effort]) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={sameEffort(config.effort, effort)}
            onClick={() => save({ effort })}
          >
            {name}
          </button>
        ))}
      </div>

      <h3 className="m-group">Your AIs, and the % you have left</h3>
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
      </div>

      <h3 className="m-group">Who does what</h3>
      <div className="m-list">
        {ROLES.map((r) => {
          const list = config.roles[r.id];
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
                  <small>{r.about}</small>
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

      <h3 className="m-group">What the team does</h3>
      <div className="m-list">
        {PARTS.map((p) => (
          <div key={p.name} className="m-row">
            <span className="grow">
              {p.name}
              <small>{p.about}</small>
            </span>
            <Switch on={p.get(config) ?? true} label={p.name} onChange={(v) => save(p.set(v) as DeepPartial<SwarmConfig>)} />
          </div>
        ))}
      </div>

      <h3 className="m-group">More</h3>
      <div className="m-list">
        <div className="m-row">
          <span className="grow">Builders at once</span>
          <b style={{ fontWeight: 600 }}>{config.workers}</b>
          <span className="m-step">
            <button
              type="button"
              aria-label="Fewer builders"
              disabled={config.workers <= 1}
              onClick={() => save({ workers: config.workers - 1 })}
            >
              −
            </button>
            <button
              type="button"
              aria-label="More builders"
              disabled={config.workers >= 12}
              onClick={() => save({ workers: config.workers + 1 })}
            >
              +
            </button>
          </span>
        </div>
        <div className="m-row">
          <span className="grow">
            Free models
            <small>Some may learn from your code</small>
          </span>
          <Switch
            on={config.freeModels}
            label="Free models"
            onChange={(freeModels) => save({ freeModels })}
          />
        </div>
      </div>

      {runs.length ? (
        <>
          <h3 className="m-group">History</h3>
          <div className="m-list">
            {runs.slice(0, 12).map((r, i) => (
              <button
                key={r.id}
                type="button"
                className="m-row"
                onClick={() => {
                  selectRun(i === 0 ? null : r.id);
                  void loadActiveRun().catch(() => {});
                  onClose();
                }}
              >
                <span
                  className="m-badge flat"
                  style={{
                    background: !r.endedAt
                      ? "var(--m-plan)"
                      : r.ok
                        ? "var(--m-green)"
                        : "var(--m-orange)",
                  }}
                >
                  {!r.endedAt ? null : r.ok ? <CheckIcon /> : <XIcon />}
                </span>
                <span className="grow m-one">{r.goal ?? "Untitled"}</span>
                <ChevronRightIcon className="chev" />
              </button>
            ))}
          </div>
        </>
      ) : null}
      {version ? <p className="m-when">MnM {version}</p> : null}
    </Sheet>
  );
}
