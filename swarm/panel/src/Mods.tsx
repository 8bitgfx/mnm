// Mods: what others, mostly the user's own agents, made for MnM. What waits for a click and everything it would run, the list, and one mod with its screen and buttons.
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";

import { api } from "./api";
import { Group, Toggle } from "./Choices";
import { Fold } from "./Fold";
import { refreshMods } from "./live";
import { canCheck, missing, needsYou, plainCommand, standOf } from "./modlist";
import { ModLibrary } from "./ModLibrary";
import { Brings, Commands, JOINS, ModIcon, Needs, useChange, Vouched, Wrong } from "./ModParts";
import { ModScreen } from "./ModScreen";
import { when } from "./plain";
import { Sheet } from "./Sheet";
import { useDraft, useInspectorData } from "./store";
import type { Mod } from "./types";
import { intoView, Switch } from "./ui";
import { useMountEffect } from "./useMountEffect";

const EVERY = 5000;

/** Everything it would run stands above the button, in full, however long it is. */
function Offer({ mod }: { mod: Mod }) {
  const { busy, error, change } = useChange();
  const { update } = mod, runs = update?.runs ?? mod.runs, hash = update ? update.hash : mod.hash;
  return (
    <section className="m-card m-mod-offer" aria-label={update ? `Update ${mod.name}` : `Install ${mod.name}`}>
      <p className="m-mod-name">{mod.name}</p>
      {mod.ask ? <p>{`${mod.ask.by} asks: ${mod.ask.why}`}</p> : null}
      {mod.about ? <p className="m-sub">{mod.about}</p> : null}
      {mod.changed ? <p className="m-err">Its files changed after you installed it, so it stands still until you say yes again.</p> : null}
      {update?.version ? <p className="m-sub">{`Version ${update.version}. You have ${mod.version || "an older one"}.`}</p> : null}
      <p className="m-mod-label">Comes from</p>
      <p className="m-mod-from">{plainCommand(update?.from || mod.from) || "Nobody said where it comes from."}</p>
      <Vouched official={mod.official} />
      {hash ? <p className="m-mod-label">{runs.length ? "It will run on this computer" : "It runs no commands."}</p> : null}
      {runs.length ? <Commands runs={runs} /> : null}
      <Needs needs={update?.needs ?? mod.needs} />
      <Brings {...mod} />
      <div className="m-stackv">
        {hash ? (
          <button type="button" className="m-btn main" aria-label={`${update ? "Update" : "Install"} ${mod.name}`} disabled={!!busy} onClick={() => void change("install", (b) => api.modInstall(b, mod.id, hash))}>
            {busy === "install" ? "One moment" : update ? "Update" : "Install"}
          </button>
        ) : null}
        {update ? null : (
          <button type="button" className="m-link tight" aria-label={`Remove ${mod.name}`} disabled={!!busy} onClick={() => void change("remove", (b) => api.modRemove(b, mod.id))}>
            {mod.changed ? "Remove it" : "No, throw it away"}
          </button>
        )}
      </div>
      <Wrong text={error} />
    </section>
  );
}

export function Stand({ mod, full = false }: { mod: Mod; full?: boolean }) {
  const { tone, text } = standOf(mod);
  return (
    <small className="m-mod-stand" data-tone={tone}>
      <i aria-hidden />
      <span className={full ? "" : "m-clamp m-two"}>{text}</span>
    </small>
  );
}

function Row({ mod, onOpen, change }: { mod: Mod; onOpen: () => void; change: ReturnType<typeof useChange>["change"] }) {
  return (
    <div className="m-row m-mod-row">
      <button type="button" className="grow" aria-label={`Open ${mod.name}`} onClick={onOpen}>
        <ModIcon mod={mod} />
        <span className="grow">
          <span className="m-clamp m-two">{mod.name}</span>
          {/* What it is for stands in it; here is what it says now. */}
          <Stand mod={mod} />
        </span>
        <ChevronRightIcon className="chev" />
      </button>
      <Switch on={mod.state === "on"} label={mod.name} onChange={(on) => void change("turn", (b) => api.modTurn(b, mod.id, on))} />
    </div>
  );
}

/** Takes a folder or a git link. What it finds waits on top like any other. */
function Add() {
  const { busy, error, change } = useChange();
  const [text, setText] = useDraft("mod");
  const box = useRef<HTMLFormElement>(null);
  const add = async () => {
    if (!text.trim() || !(await change("add", (b) => api.modAdd(b, text.trim())))) return;
    setText("");
    box.current?.closest(".m-scroll")?.scrollTo({ top: 0 });
  };
  return (
    <Fold name="From anywhere else">
      {() => (
        <>
      <form
        ref={box}
        className="m-box"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <textarea
          rows={1}
          aria-label="Folder or git link"
          placeholder="Folder or git link"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void add();
          }}
        />
        <button type="submit" className="m-send" aria-label="Add this mod" disabled={!text.trim() || !!busy}>
          <PlusIcon />
        </button>
      </form>
      <p role="status" className="m-note">{busy ? "Getting it." : "Any git link or folder with a mod in it. You see what it runs before anything is installed."}</p>
      <Wrong text={error} />
        </>
      )}
    </Fold>
  );
}

/** A question of the mod or of ours, in the panel's own words and place. */
function Sure({ question, yes, danger, onYes, onNo }: { question: string; yes: string; danger?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <section className="m-card m-mod-sure" aria-label={question} ref={intoView}>
      <p>{question}</p>
      <div className="m-stackv">
        <button type="button" className="m-btn" data-danger={danger || undefined} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="m-btn" onClick={onNo}>
          Cancel
        </button>
      </div>
    </section>
  );
}

const REMOVE = "remove";

export function One({ mod, onClose }: { mod: Mod; onClose: () => void }) {
  const { busy, error, change, clear } = useChange();
  const [asks, setAsks] = useState<{ readonly action: string } | typeof REMOVE | null>(null);
  const [said, setSaid] = useState<{ readonly ok: boolean; readonly text: string } | null>(null);
  const [about, setAbout] = useState(false);
  const on = mod.state === "on", app = on && mod.panel && mod.app === true && !needsYou(mod);
  const act = async (id: string) => {
    setAsks(null);
    setSaid(null);
    const r = await change(`act ${id}`, (b) => api.modAct(b, mod.id, id));
    if (r) setSaid({ ok: r.ok === true, text: r.text || (r.ok ? "Done." : "That didn't work.") });
  };
  const wants = (id: string) => {
    const a = mod.actions.find((x) => x.id === id);
    // Its screen can ask at any time, also over and over: a question or an action that is on its way goes first.
    if (!a || busy || asks) return;
    if (a.confirm) setAsks({ action: id });
    else void act(id);
  };
  const asked = asks && asks !== REMOVE ? mod.actions.find((a) => a.id === asks.action) : undefined;
  const sure = asked ? <Sure question={asked.confirm} yes={asked.label} onYes={() => void act(asked.id)} onNo={() => setAsks(null)} /> : null;
  const answer = (
    <>
      {said ? (
        <p role="status" className={said.ok ? "m-note m-mod-said" : "m-err m-mod-said"} ref={intoView}>
          {said.text}
        </p>
      ) : null}
      <Wrong text={error} />
    </>
  );
  const rest = (
    <>
      <p className="m-mod-name">{mod.name}</p>
      {mod.about ? <p className="m-sub">{mod.about}</p> : null}
      <div role="status" className="m-mod-now">
        <Stand mod={mod} full />
        {on && mod.status?.at ? <small>{`Checked ${when(mod.status.at)}`}</small> : null}
      </div>
      {needsYou(mod) ? <Offer mod={mod} /> : null}
      {on && missing(mod.needs).length ? <Needs needs={missing(mod.needs)} onAdd={() => void change("needs", (b) => api.modNeeds(b, mod.id))} /> : null}
      {on && mod.panel && !app ? (
        <div className="m-list m-mod-frame">
          <ModScreen key={mod.version} mod={mod} onAct={wants} />
        </div>
      ) : null}
      {app ? null : sure}
      {on && !asked && (mod.actions.length || canCheck(mod)) ? (
        <div className="m-stackv">
          {/* A screen that fills the sheet has its own buttons, each where it belongs. */}
          {(app ? [] : mod.actions).map((a) => (
            <button key={a.id} type="button" className="m-btn" disabled={!!busy} onClick={() => wants(a.id)}>
              {busy === `act ${a.id}` ? "One moment" : a.label}
            </button>
          ))}
          {canCheck(mod) ? (
            <button type="button" className="m-btn" disabled={!!busy} onClick={() => void change("check", (b) => api.modCheck(b, mod.id))}>
              {busy === "check" ? "Checking" : "Check now"}
            </button>
          ) : null}
        </div>
      ) : null}
      {app ? null : answer}
      {mod.state !== "waiting" ? (
        <div className="m-list after">
          <Toggle name="On" note={on ? undefined : "Off: nothing of it runs."} on={on} onChange={(v) => void change("turn", (b) => api.modTurn(b, mod.id, v))} />
        </div>
      ) : null}
      <Fold name="What it is made of" count={mod.version ? `Version ${mod.version}` : undefined}>
        {() => (
          <>
            <p className="m-mod-label">Comes from</p>
            <p className="m-mod-from">{plainCommand(mod.from) || "Nobody said where it comes from."}</p>
            <p className="m-mod-label">{mod.runs.length ? "It runs" : "It runs no commands."}</p>
            {mod.runs.length ? <Commands runs={mod.runs} /> : null}
            <Needs needs={mod.needs} />
            {mod.skill ? <p className="m-sub">It gives your agents a skill.</p> : null}
            {mod.team ? <p className="m-sub">{JOINS}</p> : null}
          </>
        )}
      </Fold>
      {asks === REMOVE ? (
        <Sure
          question={`Remove ${mod.name}? What it saved goes with it.`}
          yes="Yes, remove it"
          danger
          onYes={() => {
            setAsks(null);
            void change("remove", (b) => api.modRemove(b, mod.id));
          }}
          onNo={() => setAsks(null)}
        />
      ) : mod.state !== "waiting" ? (
        <button type="button" className="m-link m-mod-remove" disabled={!!busy} onClick={() => setAsks(REMOVE)}>
          {busy === "remove" ? "Removing" : "Remove"}
        </button>
      ) : null}
    </>
  );
  if (!app) return <Sheet title="Mod" full onClose={onClose}>{rest}</Sheet>;
  const lacks = missing(mod.needs).length > 0;
  return (
    <Sheet
      title={mod.name}
      mark={<ModIcon mod={mod} />}
      full
      bare
      onClose={onClose}
      lead={
        <button type="button" className="m-done" aria-pressed={about} onClick={() => setAbout(!about)}>
          {about ? "Back" : "About"}
        </button>
      }
    >
      {/* It stays there under what is about it, so it is as the user left it. */}
      <div className="m-mod-app" hidden={about}>
        {lacks ? (
          <button type="button" className="m-link tight" onClick={() => setAbout(true)}>
            It needs something from you first
          </button>
        ) : null}
        <ModScreen key={mod.version} mod={mod} onAct={wants} full />
        {sure || said || error ? (
          <div className="m-mod-over">
            {sure}
            {answer}
            {said || error ? (
              <button type="button" className="m-link tight" onClick={() => { setSaid(null); clear(); }}>
                OK
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {about ? <div className="m-scroll m-inner">{rest}</div> : null}
    </Sheet>
  );
}

export function Mods({ onClose }: { onClose: () => void }) {
  const mods = useInspectorData((s) => s.mods);
  const down = useInspectorData((s) => s.server === "down");
  const [open, setOpen] = useState<string | null>(null);
  const { error, change } = useChange();
  useMountEffect(() => {
    const look = () => void refreshMods().catch(() => {});
    look();
    const timer = setInterval(look, EVERY);
    return () => clearInterval(timer);
  });
  const waiting = (mods ?? []).filter(needsYou), there = (mods ?? []).filter((m) => m.state !== "waiting");
  const one = mods?.find((m) => m.id === open);
  return (
    <>
      <Sheet title="Mods" full onClose={onClose}>
        {!mods ? (
          <p className="m-when">{down ? "MnM isn't reachable yet. Mods show as soon as it connects." : "One moment."}</p>
        ) : !mods.length ? (
          <p className="m-sub m-mod-none">No mods yet. Any agent can make one, such as a tracker, a watchdog or a screen of your own: just ask it.</p>
        ) : null}
        {waiting.length ? (
          <>
            <Group name={waiting.length === 1 ? "Waits for you" : `${waiting.length} wait for you`} />
            {waiting.map((m) => (
              <Offer key={m.id} mod={m} />
            ))}
          </>
        ) : null}
        <Wrong text={error} />
        {there.length ? (
          <>
            <Group name="Installed" />
            <div className="m-list">
              {there.map((m) => (
                <Row key={m.id} mod={m} onOpen={() => setOpen(m.id)} change={change} />
              ))}
            </div>
          </>
        ) : null}
        {mods ? (
          <>
            <Group name="Get more" />
            <div className="m-folder">
              <ModLibrary mods={mods} start={!there.length && !waiting.length} />
              <Add />
            </div>
          </>
        ) : null}
      </Sheet>
      {one ? <One key={one.id} mod={one} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
