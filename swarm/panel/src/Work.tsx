// Work with others: connects this project to the user's own bot in Discord or Slack, and says who else may give their MnM work.
import { Fragment, useState, type FormEvent } from "react";

import { XIcon } from "lucide-react";
import { api } from "./api";
import { Group } from "./Choices";
import { Fold } from "./Fold";
import { folderName, useHost } from "./host";
import { LINE, WORK_INFO } from "./options";
import { useInspectorUi } from "./store";
import type { ChatBot, ChatKind, Chats, ChatSetup } from "./types";
import { intoView } from "./ui";
import { useMountEffect } from "./useMountEffect";

/** Runs something, and says what went wrong. */
type Try = (what: () => Promise<unknown>) => Promise<void>;

export function Work({ onChooseProject }: { onChooseProject: () => void }) {
  const chosen = useInspectorUi((s) => s.project);
  const { current } = useHost();
  const project = chosen ?? current;
  return <Card key={project} project={project} onChooseProject={onChooseProject} />;
}

function Card({ project, onChooseProject }: { project: string | null; onChooseProject: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [all, setAll] = useState<Chats | null>(null);
  const [asks, setAsks] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const look = () => api.chats(base, project).then(setAll, () => {});
  // Somebody else may let the bot in, and the browser does the rest, so this looks again by itself.
  useMountEffect(() => {
    void look();
    const timer = setInterval(() => void look(), 4000);
    return () => clearInterval(timer);
  });
  if (!all) return null; // still loading, or an older MnM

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
  const connect = (chat: string, more?: { key?: string; server?: string; me?: string }) =>
    attempt(async () => {
      if (!project) return onChooseProject();
      const { need } = await api.connectChat(base, chat, project, more);
      setAsks(need ? chat : null);
    });
  return (
    <>
      <Group name="Work with others" info={WORK_INFO} />
      <div className="m-list">
        {all.bots.map((b) => (
          <Bot key={b.id} bot={b} busy={busy} onOff={() => attempt(() => api.chatOff(base, b.id))} />
        ))}
        {all.setups.map((s) => (
          <Waits key={s.chat} setup={s} busy={busy} onServer={(server) => void connect(s.chat, { server })} onToken={(key, me) => void connect(s.chat, { key, me })} onOff={() => void attempt(() => api.chatOff(base, s.chat))} />
        ))}
        {all.here
          ? null
          : all.chats
              .filter((c) => !all.setups.some((s) => s.chat === c.chat))
              .map((c) => (
                <Fragment key={c.chat}>
                  <div className="m-row">
                    <span className="grow">
                      {c.name}
                      <small>{project ? `Share the tasks of ${folderName(project)} there` : "Choose a project first"}</small>
                    </span>
                    {asks === c.chat ? null : (
                      <button type="button" className="m-done" disabled={busy} onClick={() => void connect(c.chat)}>
                        {project ? "Connect" : "Choose"}
                      </button>
                    )}
                  </div>
                  {asks === c.chat ? <Key kind={c} busy={busy} onKey={(key) => connect(c.chat, { key })} /> : null}
                </Fragment>
              ))}
      </div>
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
  );
}

function Bot({ bot, busy, onOff }: { bot: ChatBot; busy: boolean; onOff: () => void }) {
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
        {bot.why ? <small style={{ color: "var(--m-fail)" }}>{bot.why}</small> : null}
        {bot.projects.map((p) => (p.note ? <small key={p.project}>{p.note}</small> : null))}
      </span>
      <button type="button" className="m-done" disabled={busy} onClick={onOff}>
        Disconnect
      </button>
    </div>
  );
}

/** A connection that waits for a person: here, or whoever runs the server. MnM goes on by itself, also when this is closed. */
function Waits({ setup, busy, onServer, onToken, onOff }: { setup: ChatSetup; busy: boolean; onServer: (id: string) => void; onToken: (key: string, me: string) => void; onOff: () => void }) {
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
        {setup.byHand ? <ByHand page={setup.byHand} start={!setup.url} busy={busy} onToken={onToken} /> : null}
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

function Key({ kind, busy, onKey }: { kind: ChatKind; busy: boolean; onKey: (key: string) => Promise<void> }) {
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
          Open{" "}
          <a href={kind.page} target="_blank" rel="noreferrer">
            this page of {kind.name}
          </a>
          .
        </small>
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
