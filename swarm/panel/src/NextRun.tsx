// What is different about the next run. Anything left alone follows the settings for every run.
import { useState } from "react";

import { modelName } from "./brands";
import { Group, Power, Segment, Team } from "./Choices";
import { change, isOff, matches, providerOf, sameEffort, SIZES, slug } from "./options";
import { useInspectorUi } from "./store";
import type { ModelsResponse, RunOptions, SwarmConfig } from "./types";
import { AiLogo } from "./ui";

export function NextRun({ models, config }: { models: ModelsResponse; config: SwarmConfig }) {
  const options = useInspectorUi((s) => s.options);
  const setOptions = useInspectorUi((s) => s.setOptions);
  const [all, setAll] = useState(false);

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
  return (
    <>
      <p className="m-about lead">Change something here for one run only. After you start it, this goes back to your usual settings.</p>
      {Object.keys(options).length ? (
        <button type="button" className="m-link tight" onClick={() => setOptions({})}>
          Undo all changes
        </button>
      ) : null}

      <Group name="Size of the job" changed={options.size !== undefined} />
      <Segment
        label="Size of the job"
        choices={SIZES.map((s) => ({ name: s.name, about: s.about, value: s.size }))}
        at={SIZES.findIndex((s) => s.size === options.size)}
        onPick={(size) => update({ size })}
      />

      <Power
        effort={options.effort ?? config.effort}
        changed={options.effort !== undefined}
        onPick={(effort) => update({ effort: sameEffort(effort, config.effort) ? undefined : effort })}
      />

      <Group name="AIs it may use" about="Tap one to leave it out. MnM picks the best of these for each task." changed={options.only !== undefined} />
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

      <Team
        config={config}
        options={options}
        onChange={(next, usual) => update(usual ? Object.fromEntries(Object.keys(next).map((k) => [k, undefined])) : next)}
      />
    </>
  );
}
