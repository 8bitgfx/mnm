// What the next job may use. Anything left alone follows the usual settings.
import { useState, type CSSProperties } from "react";

import { modelName } from "./brands";
import { isOff, matches, POWER, providerOf, sameEffort, slug } from "./Settings";
import { Sheet } from "./Sheet";
import { useInspectorData, useInspectorUi } from "./store";
import type { RunOptions, SwarmConfig } from "./types";
import { AiLogo, Switch } from "./ui";

const SIZES = [
  ["Auto", undefined],
  ["Small", "small"],
  ["Normal", "normal"],
  ["Big", "large"],
] as const;

type Part = { name: string; about: string; get: (c: RunOptions | SwarmConfig) => boolean | undefined; set: (on: boolean) => RunOptions };
const PARTS: ReadonlyArray<Part> = [
  { name: "Ask me questions", about: "Off: the team decides for you", get: (c) => c.ask, set: (ask) => ({ ask }) },
  { name: "Debate the plan", about: "Others try to find holes in it", get: (c) => c.council?.debate, set: (debate) => ({ council: { debate } }) },
  { name: "Hidden tests", about: "Catch work that only looks done", get: (c) => c.harshTests, set: (harshTests) => ({ harshTests }) },
  { name: "Managers check their part", about: "And order one round of fixes", get: (c) => c.laneReview, set: (laneReview) => ({ laneReview }) },
  { name: "Beat the score", about: "When the goal is a number", get: (c) => c.improve, set: (improve) => ({ improve }) },
  { name: "Final review", about: "Fresh eyes look for mistakes", get: (c) => c.review, set: (review) => ({ review }) },
];

/** Sets options, and drops those that are undefined. */
export function change(old: RunOptions, next: RunOptions): RunOptions {
  return Object.fromEntries(Object.entries({ ...old, ...next }).filter(([, v]) => v !== undefined));
}

export function setupLabel(o: RunOptions): string {
  const power = o.effort && POWER.find(([, e]) => o.effort && sameEffort(o.effort, e))?.[0];
  const off = PARTS.filter((p) => p.get(o) === false).length;
  const said = [
    o.only ? `${o.only.length} ${o.only.length === 1 ? "AI" : "AIs"}` : null,
    power,
    o.size ? SIZES.find(([, s]) => s === o.size)?.[0] : null,
    off ? `${off} off` : null,
  ].filter(Boolean);
  return said.length ? said.join(", ") : Object.keys(o).length ? "Custom" : "Usual setup";
}

export function Setup({ onClose }: { onClose: () => void }) {
  const options = useInspectorUi((s) => s.options);
  const setOptions = useInspectorUi((s) => s.setOptions);
  const models = useInspectorData((s) => s.models);
  const config = useInspectorData((s) => s.config);
  const [all, setAll] = useState(false);
  if (!models || !config) {
    return (
      <Sheet title="Setup for this job" onClose={onClose}>
        <p className="m-when">One moment, still looking at your AIs.</p>
      </Sheet>
    );
  }

  const off = new Set(models.providers.filter((p) => !p.enabled || config.providers[p.id] === false).map((p) => p.id));
  const listed = Object.values(config.roles).flat();
  const here = [...new Set(models.models.filter((m) => !off.has(providerOf(m)) && !isOff(config, m.id)).map((m) => slug(m.id)))];
  const free = new Set(models.models.filter((m) => m.free).map((m) => slug(m.id)));
  const usual = here.filter((m) => listed.some((p) => matches(p, m)) && (config.freeModels || !free.has(m)));
  const on = new Set(options.only?.filter((m) => here.includes(m)) ?? usual);
  // The usual ones and any picked by hand first; the rest only when asked for.
  const first = here.filter((m) => usual.includes(m) || on.has(m));
  const shown = all ? [...first, ...here.filter((m) => !first.includes(m))] : first;
  const update = (next: RunOptions) => setOptions(change(useInspectorUi.getState().options, next));
  const tap = (model: string) => {
    const next = on.has(model) ? [...on].filter((m) => m !== model) : [...on, model];
    if (!next.length) return;
    update({ only: next.length === usual.length && next.every((m) => usual.includes(m)) ? undefined : next });
  };
  const effort = options.effort ?? config.effort;

  return (
    <Sheet title="Setup for this job" full onClose={onClose}>
      <h3 className="m-group" style={{ marginTop: 6 }}>
        AIs it may use
      </h3>
      <div className="m-picks">
        {shown.map((m) => (
          <button key={m} type="button" role="checkbox" aria-checked={on.has(m)} className="m-pick" disabled={on.size === 1 && on.has(m)} onClick={() => tap(m)}>
            <AiLogo model={m} size={34} />
            {modelName(m)}
          </button>
        ))}
      </div>
      {here.length > first.length ? (
        <button type="button" className="m-link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${here.length - first.length} more`}
        </button>
      ) : null}

      <h3 className="m-group">Power</h3>
      <div className="m-seg" role="radiogroup" aria-label="Power" style={{ "--at": POWER.findIndex(([, e]) => sameEffort(effort, e)) } as CSSProperties}>
        {POWER.map(([name, e]) => (
          <button key={name} type="button" role="radio" aria-checked={sameEffort(effort, e)} onClick={() => update({ effort: sameEffort(e, config.effort) ? undefined : e })}>
            {name}
          </button>
        ))}
      </div>

      <h3 className="m-group">Size of the job</h3>
      <div className="m-seg" role="radiogroup" aria-label="Size of the job" style={{ "--n": 4, "--at": SIZES.findIndex(([, s]) => s === options.size) } as CSSProperties}>
        {SIZES.map(([name, size]) => (
          <button key={name} type="button" role="radio" aria-checked={options.size === size} onClick={() => update({ size })}>
            {name}
          </button>
        ))}
      </div>

      <h3 className="m-group">What the team does</h3>
      <div className="m-list">
        {PARTS.map((p) => {
          const usually = p.get(config) ?? true;
          return (
            <div key={p.name} className="m-row">
              <span className="grow">
                {p.name}
                <small>{p.about}</small>
              </span>
              <Switch
                on={p.get(options) ?? usually}
                label={p.name}
                onChange={(v) => {
                  const [key, value] = Object.entries(p.set(v))[0] ?? [];
                  if (key) update({ [key]: v === usually ? undefined : value });
                }}
              />
            </div>
          );
        })}
      </div>
      {Object.keys(options).length ? (
        <button type="button" className="m-link" onClick={() => setOptions({})}>
          Back to my usual setup
        </button>
      ) : null}
    </Sheet>
  );
}
