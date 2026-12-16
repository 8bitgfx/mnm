// The parts of Settings that look the same for every run and for the next one.
import { InfoIcon } from "lucide-react";
import { useId, useRef, type CSSProperties } from "react";

import { LEVEL_INFO, LEVELS, levelOf, PARTS, type Info } from "./options";
import type { RunOptions, SwarmConfig } from "./types";
import { Switch } from "./ui";

/** A few choices in one bar. */
export function Segment<T>(props: { label: string; choices: ReadonlyArray<{ name: string; value: T }>; at: number; onPick: (value: T) => void }) {
  const last = props.choices.length - 1;
  return (
    <div
      className="m-seg"
      role="radiogroup"
      aria-label={props.label}
      style={{ "--n": props.choices.length, "--at": props.at } as CSSProperties}
      onKeyDown={(e) => {
        // One stop for Tab, and the arrows choose, as in any group of choices.
        const step = ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = props.at < 0 ? 0 : props.at + step < 0 ? last : props.at + step > last ? 0 : props.at + step;
        props.onPick(props.choices[next]!.value);
        e.currentTarget.querySelectorAll<HTMLElement>("button")[next]?.focus();
      }}
    >
      {props.choices.map((c, i) => (
        <button key={c.name} type="button" role="radio" aria-checked={i === props.at} tabIndex={i === Math.max(0, props.at) ? 0 : -1} onClick={() => props.onPick(c.value)}>
          {c.name}
        </button>
      ))}
    </div>
  );
}

/** The name of a setting, and a button that says what it does in a small window. `changed` marks what is different for the next run. */
export function Name({ name, info, changed }: { name: string; info?: Info; changed?: boolean }) {
  return (
    <span className="m-name">
      {name}
      {info ? <InfoButton name={name} info={info} /> : null}
      {changed ? <i className="m-changed">Changed</i> : null}
    </span>
  );
}

/** The browser's own popover: it lies on top of everything, and closes on a click elsewhere or Escape. */
function InfoButton({ name, info }: { name: string; info: Info }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const place = () => {
    const el = box.current;
    const at = button.current?.getBoundingClientRect();
    if (!el || !at) return;
    const width = Math.min(300, innerWidth - 24);
    const below = at.bottom < innerHeight * 0.5;
    Object.assign(el.style, {
      width: `${width}px`,
      left: `${Math.max(12, Math.min(at.left - 24, innerWidth - width - 12))}px`,
      top: below ? `${at.bottom + 6}px` : "auto",
      bottom: below ? "auto" : `${innerHeight - at.top + 6}px`,
      // A long one scrolls inside the window.
      maxHeight: `${(below ? innerHeight - at.bottom : at.top) - 18}px`,
      overflowY: "auto",
    });
    // It would stay behind when its button scrolls away.
    const gone = (e: Event) => {
      if (el.contains(e.target as Node)) return;
      removeEventListener("scroll", gone, true);
      el.hidePopover();
    };
    addEventListener("scroll", gone, true);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="m-info"
        aria-label={`About ${name}`}
        popoverTarget={id}
        onKeyDown={(e) => {
          // Escape closes this window, not the sheet under it.
          if (e.key === "Escape" && box.current?.matches(":popover-open")) e.stopPropagation();
        }}
      >
        <InfoIcon />
      </button>
      <div ref={box} id={id} popover="auto" className="m-about" onBeforeToggle={(e) => e.newState === "open" && place()}>
        <b>{name}</b>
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
  const list = (parts: typeof PARTS) => (
      <div className="m-list">
        {parts.map((p) => {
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
  );
  return (
    <>
      <Group name="Steps" />
      {list(PARTS.filter((p) => !p.onlyBuild))}
      <Group name="Only in Build" info={{ text: "Plan jobs never do these, so there the switches change nothing." }} />
      {list(PARTS.filter((p) => p.onlyBuild))}
    </>
  );
}
