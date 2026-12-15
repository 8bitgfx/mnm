// The parts of Settings that look the same for every run and for the next one.
import { InfoIcon } from "lucide-react";
import { useId, useState, type CSSProperties } from "react";

import { LEVEL_INFO, LEVELS, levelOf, PARTS, type Info } from "./options";
import type { RunOptions, SwarmConfig } from "./types";
import { Switch } from "./ui";

/** A few choices in one bar. */
export function Segment<T>(props: { label: string; choices: ReadonlyArray<{ name: string; value: T }>; at: number; onPick: (value: T) => void }) {
  return (
    <div className="m-seg" role="radiogroup" aria-label={props.label} style={{ "--n": props.choices.length, "--at": props.at } as CSSProperties}>
      {props.choices.map((c, i) => (
        <button key={c.name} type="button" role="radio" aria-checked={i === props.at} onClick={() => props.onPick(c.value)}>
          {c.name}
        </button>
      ))}
    </div>
  );
}

/** The name of a setting, and a button that unfolds what it does. `changed` marks what is different for the next run. */
export function Name({ name, info, changed }: { name: string; info?: Info; changed?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <span className="m-name">
        {name}
        {info ? (
          <button type="button" className="m-info" aria-label={`About ${name}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <InfoIcon />
          </button>
        ) : null}
        {changed ? <i className="m-changed">Changed</i> : null}
      </span>
      {info ? (
        <div id={id} className="m-fold" data-open={open || undefined} inert={!open}>
          <div className="m-about">
            <p>{info.text}</p>
            {info.choices ? (
              <dl>
                {info.choices.map(([choice, means]) => (
                  <div key={choice}>
                    <dt>{choice}</dt>
                    <dd>{means}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** The heading of a group of settings. */
export const Group = (props: { name: string; info?: Info; changed?: boolean }) => (
  <div className="m-group" role="heading" aria-level={3} aria-label={props.name}>
    <Name {...props} />
  </div>
);

type Effort = SwarmConfig["effort"];
export function Reasoning({ effort, changed = false, onPick }: { effort: Effort; changed?: boolean; onPick: (effort: Effort) => void }) {
  return (
    <>
      <Group name="Reasoning level" info={LEVEL_INFO} changed={changed} />
      <Segment label="Reasoning level" choices={LEVELS.map((l) => ({ name: l.name, value: l.effort }))} at={levelOf(effort)} onPick={onPick} />
    </>
  );
}

/** The steps that can be switched off. With `options`, they show and change the next run only. */
export function Steps({ config, options, onChange }: { config: SwarmConfig; options?: RunOptions; onChange: (next: RunOptions, usual: boolean) => void }) {
  return (
    <>
      <Group name="Steps" />
      <div className="m-list">
        {PARTS.map((p) => {
          const usually = p.get(config) ?? true;
          const own = options && p.get(options);
          return (
            <div key={p.name} className="m-row">
              <div className="grow">
                <Name name={p.name} info={p.info} changed={own !== undefined} />
                {options?.size === "small" && p.notSmall ? <small>Skipped on small jobs</small> : null}
              </div>
              <Switch on={own ?? usually} label={p.name} onChange={(v) => onChange(p.set(v), v === usually)} />
            </div>
          );
        })}
      </div>
    </>
  );
}
