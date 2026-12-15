// The parts of Settings that look the same for every run and for the next one.
import type { CSSProperties } from "react";

import { PARTS, POWER, sameEffort } from "./options";
import type { RunOptions, SwarmConfig } from "./types";
import { Switch } from "./ui";

/** A few choices in one bar, with a line under it about the one that is picked. */
export function Segment<T>(props: {
  label: string;
  choices: ReadonlyArray<{ name: string; about?: string; value: T }>;
  at: number;
  onPick: (value: T) => void;
}) {
  const about = props.choices[props.at]?.about;
  return (
    <>
      <div className="m-seg" role="radiogroup" aria-label={props.label} style={{ "--n": props.choices.length, "--at": props.at } as CSSProperties}>
        {props.choices.map((c, i) => (
          <button key={c.name} type="button" role="radio" aria-checked={i === props.at} onClick={() => props.onPick(c.value)}>
            {c.name}
          </button>
        ))}
      </div>
      {about ? (
        <p className="m-about" aria-live="polite">
          {about}
        </p>
      ) : null}
    </>
  );
}

/** The name of a group of settings. `changed` marks what is different for the next run. */
export function Group({ name, about, changed }: { name: string; about?: string; changed?: boolean }) {
  return (
    <>
      <h3 className="m-group">
        {name}
        {changed ? <Changed /> : null}
      </h3>
      {about ? <p className="m-about lead">{about}</p> : null}
    </>
  );
}

const Changed = () => <i className="m-changed">Changed</i>;

type Effort = SwarmConfig["effort"];
export function Power({ effort, changed, onPick }: { effort: Effort; changed?: boolean; onPick: (effort: Effort) => void }) {
  return (
    <>
      <Group name="Thinking power" {...(changed && { changed })} />
      <Segment
        label="Thinking power"
        choices={POWER.map((p) => ({ name: p.name, about: p.about, value: p.effort }))}
        at={POWER.findIndex((p) => sameEffort(effort, p.effort))}
        onPick={onPick}
      />
    </>
  );
}

/** The switches for what the team does. With `options`, they show and change the next run only. */
export function Team({ config, options, onChange }: { config: SwarmConfig; options?: RunOptions; onChange: (next: RunOptions, usual: boolean) => void }) {
  return (
    <>
      <Group name="What the team does" about="Each step makes the result safer, and takes more time and usage." />
      <div className="m-list">
        {PARTS.map((p) => {
          const usually = p.get(config) ?? true;
          const own = options && p.get(options);
          return (
            <div key={p.name} className="m-row">
              <span className="grow">
                {p.name}
                {own === undefined ? null : <Changed />}
                <small>{options?.size === "small" && p.notSmall ? "Small jobs skip this." : p.about}</small>
              </span>
              <Switch on={own ?? usually} label={p.name} onChange={(v) => onChange(p.set(v), v === usually)} />
            </div>
          );
        })}
      </div>
    </>
  );
}
