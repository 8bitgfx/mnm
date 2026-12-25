// Work with others: connects this project to the user's own bot in Discord or Slack, and says who else may give their MnM work.
import { Fragment, useState, type FormEvent } from "react";

import { XIcon } from "lucide-react";
import { api } from "./api";
import { Toggle } from "./Choices";
import { Fold } from "./Fold";
import { folderName, useHost } from "./host";
import { LINE, TOGETHER_INFO, WORK_INFO } from "./options";
import { useSave } from "./save";
import { SharedGoals } from "./Shared";
import { useInspectorUi } from "./store";
import type { ChatBot, ChatKind, Chats, ChatSetup, SwarmConfig } from "./types";
import { intoView } from "./ui";
import { useMountEffect } from "./useMountEffect";

/** Runs something, and says what went wrong. */
type Try = (what: () => Promise<unknown>) => Promise<void>;

export function Work({ config, onChooseProject }: { config: SwarmConfig; onChooseProject: () => void }) {
  const chosen = useInspectorUi((s) => s.project);
  const { current } = useHost();
  const project = chosen ?? current;
  return <Card key={project} config={config} project={project} onChooseProject={onChooseProject} />;
}

/** Beside the closed line: what needs the user first, then what is connected. */
const standing = ({ bots, setups }: Chats) =>
  setups.length ? "Waits for you" : bots.some((b) => b.state === "refused" || b.why || b.projects.some((p) => p.trouble || p.moved)) ? "Needs a look" : bots.length ? [...new Set(bots.map((b) => b.name))].join(", ") : "Not connected";

function Card({ config, project, onChooseProject }: { config: SwarmConfig; project: string | null; onChooseProject: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [all, setAll] = useState<Chats | null>(null);
  const [asks, setAsks] = useState<{ chat: string; project: string; place: string; remotes?: ReadonlyArray<{ name: string; url: string }> } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { save, failed } = useSave(config);
  const look = () => api.chats(base, project).then(setAll, () => {});
  // Somebody else may let the bot in, and the browser does the rest, so this looks again by itself.
  useMountEffect(() => {
    void look();
    const timer = setInterval(() => void look(), 4000);
    return () => clearInterval(timer);
  });
  if (!all) return <Fold name="Work with others">{() => <p className="m-note left">One moment.</p>}</Fold>;

  const attempt: Try = async (what) => {
    setBusy(true);
    setError("");
    try {
      await what();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
    await look();
    setBusy(false);
  };
  const connect = (chat: string, more?: { key?: string; server?: string; me?: string; remote?: string }, root = project) =>
    attempt(async () => {
      if (!root) return onChooseProject();
      const { need, place, remotes } = await api.connectChat(base, chat, root, more);
      setAsks(need ? { chat, project: root, place: place ?? "", remotes } : null);
    });
  const asked = (chat: string) => {
    const kind = asks?.chat === chat ? all.chats.find((c) => c.chat === chat) : null;
    if (asks?.remotes && kind) return <Remotes all={asks.remotes} busy={busy} onPick={(remote) => void connect(chat, { remote }, asks.project)} />;
    return asks && kind ? <Key kind={kind} place={asks.place} busy={busy} onKey={(key) => connect(chat, { key }, asks.project)} /> : null;
  };
  // Of a project that moved, the form is where the button was, and nowhere else.
  const along = asks ? all.bots.find((b) => b.projects.some((p) => p.moved && p.project === asks.project))?.id : undefined;
  return (
    <Fold name="Work with others" count={standing(all)}>
      {() => (
        <>
      <p className="m-note left">{WORK_INFO.text}</p>
      <div className="m-list">
        {all.bots.map((b) => (
          <Fragment key={b.id}>
            <Bot bot={b} busy={busy} waits={all.setups.map((s) => s.project)} onMoved={(chat, root) => void connect(chat, {}, root)} onAgain={() => void connect(b.chat, {}, all.here === b.id ? project : (b.projects[0]?.project ?? project))} onOff={() => void attempt(() => api.chatOff(base, b.id))} />
            {asks && along === b.id ? asked(asks.chat) : b.state === "refused" && !along ? asked(b.chat) : null}
          </Fragment>
        ))}
        {all.setups.map((s) => (
          <Fragment key={s.chat}>
          <Waits setup={s} busy={busy} onServer={(server) => void connect(s.chat, { server }, s.project)} onToken={(key, me) => void connect(s.chat, { key, me }, s.project)} onAgain={() => void connect(s.chat, {}, s.project)} onOff={() => void attempt(() => api.chatCancel(base, s.chat))} />
            {along ? null : asked(s.chat)}
          </Fragment>
        ))}
        {all.here
          ? null
          : all.chats
              .filter((c) => !all.setups.some((s) => s.chat === c.chat) && !all.bots.some((b) => b.chat === c.chat && b.state === "refused"))
              .map((c) => (
                <Fragment key={c.chat}>
                  <div className="m-row">
                    <span className="grow">
                      {c.name}
                      <small>{project ? `Share the tasks of ${folderName(project)} there` : "Choose a project first"}</small>
                    </span>
                    {asks?.chat === c.chat && !along ? null : (
                      <button type="button" className="m-done" disabled={busy} onClick={() => void connect(c.chat)}>
                        {project ? "Connect" : "Choose"}
                      </button>
                    )}
                  </div>
                  {along ? null : asked(c.chat)}
                </Fragment>
              ))}
        <SharedGoals />
        {config.together === undefined ? null : <Toggle name="Work together by itself" info={TOGETHER_INFO} on={config.together} onChange={(together) => save({ together })} />}
      </div>
      {failed ? (
        <p role="alert" className="m-err">
          That change wasn't saved. Try again.
        </p>
      ) : null}
      {error ? (
        <p key={error} role="alert" className="m-err" ref={intoView}>
          {error}
        </p>
      ) : null}
      {all.bots.map((b) => (
        <Fold key={b.id} name={all.bots.length > 1 ? `Who may give your MnM work in ${b.serverName}` : "Who may give your MnM work"} count={b.people.length ? `You and ${b.people.length} more` : "Only you"}>
          {() => <People bot={b} busy={busy} onSet={(user, name, yes) => attempt(() => api.chatPerson(base, b.id, user, name, yes))} />}
        </Fold>
      ))}
        </>
      )}
    </Fold>
  );
}

/** `waits`: the projects with a connection that isn't ready. */
function Bot({ bot, busy, waits, onMoved, onAgain, onOff }: { bot: ChatBot; busy: boolean; waits: ReadonlyArray<string>; onMoved: (chat: string, project: string) => void; onAgain: () => void; onOff: () => void }) {
  return (
    <div className="m-row">
      <span className="grow">
        {bot.name}, {bot.serverName}
        <small>
          {LINE[bot.state] ?? bot.state}
          {bot.projects.map((p) => (
            <span key={p.project}>
              {" · "}
              {p.url ? (
                <a href={p.url} target="_blank" rel="noreferrer">
                  {folderName(p.project)}
                </a>
              ) : (
                folderName(p.project)
              )}
            </span>
          ))}
        </small>
        {bot.guessed ? <small>Connected for {bot.me.id}, who clicked Allow. Not you? Disconnect.</small> : null}
        {bot.why ? <small style={{ color: "var(--m-fail)" }}>{bot.why}</small> : null}
        {[...new Set(bot.projects.map((p) => p.note))].map((note) => (note ? <small key={note}>{note}</small> : null))}
        {bot.projects.map((p) =>
          p.trouble || p.moved ? (
            <Fragment key={p.project}>
              <small style={{ color: "var(--m-fail)" }}>
                {folderName(p.project)}: {p.trouble || `its tasks are in ${p.moved?.name} now${p.moved?.serverName ? `, in ${p.moved.serverName}` : ""}.`}
              </small>
              {p.moved && !waits.includes(p.project) ? (
                <button type="button" className="m-done" aria-label={`Connect again: ${folderName(p.project)}`} disabled={busy} onClick={() => p.moved && onMoved(p.moved.chat, p.project)}>
                  Connect again
                </button>
              ) : null}
            </Fragment>
          ) : null,
        )}
      </span>
      {bot.state === "refused" ? (
        <button type="button" className="m-done" disabled={busy} onClick={onAgain}>
          Connect again
        </button>
      ) : null}
      <button type="button" className="m-done" disabled={busy} onClick={onOff}>
        Disconnect
      </button>
    </div>
  );
}

/** A project with several remotes: one of them shares the tasks. */
function Remotes({ all, busy, onPick }: { all: ReadonlyArray<{ name: string; url: string }>; busy: boolean; onPick: (name: string) => void }) {
  return (
    <div className="m-row">
      <span className="grow">
        Where should the tasks be kept?
        <small>Everyone who can read that repo can read them.</small>
        {all.map((r) => (
          <button key={r.name} type="button" className="m-done" disabled={busy} title={r.url} onClick={() => onPick(r.name)}>
            {r.url.replace(/^https:\/\/(www\.)?|\.git$/g, "") || r.name}
          </button>
        ))}
      </span>
    </div>
  );
}

/** A connection that waits for a person: here, or whoever runs the server. MnM goes on by itself, also when this is closed. */
function Waits({ setup, busy, onServer, onToken, onAgain, onOff }: { setup: ChatSetup; busy: boolean; onServer: (id: string) => void; onToken: (key: string, me: string) => void; onAgain: () => void; onOff: () => void }) {
  return (
    <div className="m-row">
      <span className="grow">
        {setup.name} for {folderName(setup.project)}
        {setup.step === "server" ? (
          <small>
            <a href={setup.url} target="_blank" rel="noreferrer">
              Let the bot into your server
            </a>
            . If you may not add bots there, send this link to whoever runs the server. MnM waits and does the rest.
          </small>
        ) : null}
        {setup.step === "server" ? <small style={{ userSelect: "all", overflowWrap: "anywhere" }}>{setup.url}</small> : null}
        {setup.step === "install" && setup.url ? (
          <small>
            <a href={setup.url} target="_blank" rel="noreferrer">
              Click Allow in Slack
            </a>
            . If an admin has to agree first, open this link again after that.
          </small>
        ) : null}
        {setup.byHand && !setup.refused ? <ByHand page={setup.byHand} start={!setup.url} busy={busy} onToken={onToken} /> : null}
        {setup.step === "room" && !setup.error ? <small>Making the place for the tasks…</small> : null}
        {setup.step === "choose" ? (
          <>
            <small>Your bot is in several servers. Which one?</small>
            {setup.servers.map((s) => (
              <button key={s.id} type="button" className="m-done" disabled={busy} onClick={() => onServer(s.id)}>
                {s.name}
              </button>
            ))}
          </>
        ) : null}
        {setup.error ? (
          <small role="alert" style={{ color: "var(--m-fail)" }}>
            {setup.error}
          </small>
        ) : null}
        {setup.refused ? (
          <button type="button" className="m-done" disabled={busy} onClick={onAgain}>
            Start again
          </button>
        ) : null}
      </span>
      <button type="button" className="m-done" disabled={busy} onClick={onOff}>
        Cancel
      </button>
    </div>
  );
}

/** Slack doesn't always lead back to MnM, and after a restart it can't. Then the token goes by hand. */
function ByHand({ page, start, busy, onToken }: { page: string; start: boolean; busy: boolean; onToken: (key: string, me: string) => void }) {
  const [open, setOpen] = useState(start);
  const [key, setKey] = useState("");
  const [me, setMe] = useState("");
  if (!open) {
    return (
      <button type="button" className="m-link" onClick={() => setOpen(true)}>
        Slack didn't lead back here?
      </button>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onToken(key.trim(), me.trim());
        setKey("");
      }}
    >
      <small>
        On{" "}
        <a href={page} target="_blank" rel="noreferrer">
          this page
        </a>{" "}
        install the app if it isn't yet, and copy the Bot User OAuth Token. Your member ID is in your Slack profile, under the three dots.
      </small>
      <div className="m-key">
        <input type="password" autoComplete="off" spellCheck={false} aria-label="Bot User OAuth Token" placeholder="xoxb-…" value={key} onChange={(e) => setKey(e.target.value)} />
        <input autoComplete="off" spellCheck={false} aria-label="Your Slack member ID" placeholder="Your member ID" value={me} onChange={(e) => setMe(e.target.value)} />
        <button type="submit" className="m-done" disabled={busy || !key.trim() || !me.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

function Key({ kind, place, busy, onKey }: { kind: ChatKind; place: string; busy: boolean; onKey: (key: string) => Promise<void> }) {
  const [key, setKey] = useState("");
  const save = (e: FormEvent) => {
    e.preventDefault();
    const given = key.trim();
    setKey("");
    void onKey(given);
  };
  return (
    <form className="m-row m-keyrow" onSubmit={save}>
      <div>
        Your own {kind.name} bot, once
        <small>
          <a href={kind.page} target="_blank" rel="noreferrer">
            This page of {kind.name}
          </a>{" "}
          opens in your browser.
        </small>
        {place ? <small>This project's tasks are in {place}, so your bot has to go there.</small> : null}
        {kind.steps.map((s, i) => (
          <small key={s}>
            {i + 1}. {s}
          </small>
        ))}
      </div>
      <div className="m-key">
        <input type="password" autoComplete="off" spellCheck={false} aria-label={kind.key} placeholder={kind.key} value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="m-done" disabled={busy || !key.trim()}>
          {busy ? "Trying…" : "Connect"}
        </button>
      </div>
    </form>
  );
}

function People({ bot, busy, onSet }: { bot: ChatBot; busy: boolean; onSet: (user: string, name: string, yes: boolean) => Promise<void> }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const add = (e: FormEvent) => {
    e.preventDefault();
    void onSet(id.trim(), name.trim(), true).then(() => {
      setId("");
      setName("");
    });
  };
  return (
    <>
      <p className="m-note left">They can have your MnM take, stop and answer tasks, which uses your AI limits. Only you can approve finished work.</p>
      <div className="m-list">
        {bot.people.map((p) => (
          <div key={p.id} className="m-row">
            <span className="grow">{p.name}</span>
            <button type="button" className="m-icon" aria-label={`Remove: ${p.name}`} disabled={busy} onClick={() => void onSet(p.id, "", false)}>
              <XIcon />
            </button>
          </div>
        ))}
        <form className="m-row m-keyrow" onSubmit={add}>
          <div className="m-key">
            <input autoComplete="off" spellCheck={false} aria-label={`Their ${bot.name} user ID`} placeholder={`Their ${bot.name} user ID`} value={id} onChange={(e) => setId(e.target.value)} />
            <input autoComplete="off" aria-label="Their name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="m-done" disabled={busy || !id.trim()}>
              Add
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
