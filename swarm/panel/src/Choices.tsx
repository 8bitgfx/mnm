// The parts that Settings is made of.
import { InfoIcon } from "lucide-react";
import { useId, useRef, type CSSProperties } from "react";

import { LEVEL_INFO, LEVELS, PARTS, SHOWN, shownOf, type Info } from "./options";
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

/** The name of a setting, and a button that says what it does in a small window. */
export function Name({ name, info }: { name: string; info?: Info }) {
  return (
    <span className="m-name">
      {name}
      {info ? <InfoButton name={name} info={info} /> : null}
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
export const Group = (props: { name: string; info?: Info }) => (
  <div className="m-group" role="heading" aria-level={3} aria-label={props.name}>
    <Name {...props} />
  </div>
);

type Effort = SwarmConfig["effort"];
export function Reasoning({ effort, onPick }: { effort: Effort; onPick: (effort: Effort) => void }) {
  return (
    <>
      <Group name="Speed or care" info={LEVEL_INFO} />
      <Segment label="Reasoning level" choices={SHOWN.map((s) => ({ name: s.name, value: LEVELS.find((l) => l.name === s.level)!.effort }))} at={shownOf(effort)} onPick={onPick} />
      <p className="m-note">{SHOWN[shownOf(effort)]?.says ?? "Your own mix, set per role."}</p>
    </>
  );
}

/** One setting that is on or off. Settings is mostly these: one line each. */
export function Toggle({ name, info, note, on, onChange }: { name: string; info?: Info; note?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="m-row">
      <div className="grow">
        <Name name={name} info={info} />
        {note ? <small>{note}</small> : null}
      </div>
      <Switch on={on} label={name} onChange={onChange} />
    </div>
  );
}

/** The steps that can be switched off, in one list. */
export function Steps({ config, onChange }: { config: SwarmConfig; onChange: (next: RunOptions) => void }) {
  return (
    <div className="m-list">
      {PARTS.map((p) => (
        <Toggle key={p.name} name={p.name} info={p.info} note={`${p.recommended ? "Recommended. " : ""}${p.onlyBuild ? "Builds only. " : ""}${p.says}`} on={p.get(config) ?? true} onChange={(v) => onChange(p.set(v))} />
      ))}
    </div>
  );
}
