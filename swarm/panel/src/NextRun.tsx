// What is different about the next run. Anything left alone follows the settings for every run.
import { useState } from "react";

import { modelName } from "./brands";
import { Group, Reasoning, Segment, Steps } from "./Choices";
import { allows, change, isOff, providerOf, sameEffort, SIZE_INFO, SIZES, slug } from "./options";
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
  const usual = here.filter((m) => models.models.some((x) => slug(x.id) === m && allows(listed, x)) && (config.freeModels || !free.has(m)));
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
      {Object.keys(options).length ? (
        <button type="button" className="m-link tight" onClick={() => setOptions({})}>
          Undo all changes
        </button>
      ) : null}

      <Group name="Job size" info={SIZE_INFO} changed={options.size !== undefined} />
      <Segment
        label="Job size"
        choices={SIZES.map((s) => ({ name: s.name, value: s.size }))}
        at={SIZES.findIndex((s) => s.size === options.size)}
        onPick={(size) => update({ size })}
      />

      <Reasoning
        effort={options.effort ?? config.effort}
        changed={options.effort !== undefined}
        onPick={(effort) => update({ effort: sameEffort(effort, config.effort) ? undefined : effort })}
      />

      <Group name="Models" info={{ text: "Only the lit ones may work on this run. MnM picks the best of them for each task." }} changed={options.only !== undefined} />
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

      <Steps
        config={config}
        options={options}
        onChange={(next, usual) => update(usual ? Object.fromEntries(Object.keys(next).map((k) => [k, undefined])) : next)}
      />
    </>
  );
}
