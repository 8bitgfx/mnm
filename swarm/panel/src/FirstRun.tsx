// The first-run screen: three short screens on what MnM is, then one choice at a time, each with a good answer already
// picked. It takes the place of the swarm. The rules behind it are in tour.ts.
import { CheckIcon, ChevronLeftIcon, CircleHelpIcon, HammerIcon, HeartHandshakeIcon, LightbulbIcon, MessageSquareTextIcon, PresentationIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { api } from "./api";
import { modelName } from "./brands";
import { Group, Name } from "./Choices";
import { Examples } from "./Examples";
import { openProviders, useHost } from "./host";
import { refreshFirstRun, refreshModels } from "./live";
import { CONTRIBUTE_INFO, FREE_INFO, PARTS, providerOf, providersInfo, REVIEWERS_INFO, slug, type Info } from "./options";
import { AnswerPicture, CheckPicture, MeetPicture, TeamPicture } from "./Pictures";
import { type DeepPartial, mergeConfig, useSave } from "./save";
import { SCOPES } from "./scope";
import { useInspectorUi } from "./store";
import { companies, emptyRoles, INTRO, isIntro, pair, placeOf, reviewersNow, reviewersPicked, stepsFor, suggest, usableModels, type StepId } from "./tour";
import type { FirstRun, ModelsResponse, SwarmConfig } from "./types";
import { AiLogo, Gauge, Switch } from "./ui";

const SCORES_INFO: Info = { text: "MnM picks models by public test scores. A free key from Artificial Analysis adds more of them. It is kept in MnM's vault on this computer, and only sent to Artificial Analysis." };
const SAYS: Record<StepId, { title: string; text: string }> = {
  hello: { title: "A team of AIs that check each other", text: "MnM sits AIs from different companies at one table. They plan, build and test each other's work, so a mistake one AI makes, another one catches." },
  when: { title: "When to use it", text: "For work where a wrong answer costs you. Small things? Just ask your agent as usual." },
  how: { title: "How to start one", text: "Ask your agent in the chat, in your own words. Then follow it here: who is at work, what is done, and any question for you." },
  t3: { title: "Two switches in T3 Code", text: "Only you can turn these on, in T3 Code's own settings. Each turns to On here by itself once it is done." },
  ais: { title: "Which AIs may join?", text: "MnM only uses the AIs you leave on, on the plans you already have." },
  reviewers: { title: "Who checks the work?", text: "A checker from another company sees what the first AI misses. We picked good ones. Change later in Settings." },
  habits: { title: "How MnM works with you", text: "Good defaults are on. Change later in Settings." },
  tabs: { title: "Which jobs do you see?", text: "In the tabs and the history. Change later in Settings." },
  go: { title: "You're ready", text: "In your chat, say \"ask MnM\" for a hard question or \"build with MnM\" for something big. Or start from one of these." },
};

/** The three screens before the setup: what MnM is, when to use it, and how. Pictures, not walls of text. */
function Intro({ step }: { step: StepId }) {
  if (step === "hello") return <MeetPicture />;
  if (step === "when")
    return (
      <div className="m-uses">
        <div className="m-use">
          <LightbulbIcon aria-hidden />
          <b>Hard questions</b>
          <span>Which database fits us? Is the new code really faster?</span>
          <small>You get an answer another AI tried to prove wrong.</small>
        </div>
        <div className="m-use">
          <HammerIcon aria-hidden />
          <b>Big builds</b>
          <span>A new feature or a whole app, mostly from scratch.</span>
          <small>A team builds and tests it on its own branch.</small>
        </div>
      </div>
    );
  return (
    <>
      <div className="m-pic m-pic-chat" aria-hidden>
        <span className="m-bubble">ask MnM which cache is faster</span>
        <span className="m-bubble">build with MnM a page with our stats</span>
      </div>
    </>
  );
}

/**
 * Something the user has to switch on in T3 Code. Not a checkbox: a status that reads Off or On, the steps in plain
 * words, and a button that opens the right page of T3's settings when the panel can. It turns On by itself.
 */
function Todo({ done, name, why, steps, button }: { done: boolean; name: string; why: string; steps: string; button?: { label: string; onClick: () => void } | undefined }) {
  return (
    <div className="m-row m-todo">
      <span className="grow">
        {name}
        <small>{done ? "On. Nothing to do." : why}</small>
        {done ? null : <small className="m-todo-steps">{steps}</small>}
        {button && !done ? (
          <button type="button" className="m-done" onClick={button.onClick}>
            {button.label}
          </button>
        ) : null}
      </span>
      <span className="m-state" data-on={done || undefined}>
        {done ? <CheckIcon aria-hidden /> : null}
        {done ? "On" : "Off"}
      </span>
    </div>
  );
}

function Habit({ icon, name, says, on, onChange }: { icon: ReactNode; name: string; says: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="m-row">
      {icon}
      <span className="grow">
        {name}
        <small>{says}</small>
      </span>
      <Switch on={on} label={name} onChange={onChange} />
    </div>
  );
}

function ScoresKey({ saved }: { saved: boolean }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaid(null);
    try {
      const { works } = await api.saveScoresKey(base, key.trim());
      setKey("");
      setSaid(works ? { bad: false, text: "Saved. The scores are in." } : { bad: true, text: "Saved, but no scores came back. Is the key right?" });
      await refreshFirstRun().catch(() => {});
    } catch (e) {
      setSaid({ bad: true, text: e instanceof Error ? `${e.message}.` : "That wasn't saved. Try again." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="m-row m-keyrow" onSubmit={save}>
      <div>
        <Name name="Better model picking" info={SCORES_INFO} />
        {saved && !said ? (
          <small>Your key is saved</small>
        ) : (
          <small role="status">
            {said ? said.text : (
              <>
                With a free key from{" "}
                <a href="https://artificialanalysis.ai/data-api" target="_blank" rel="noreferrer">
                  Artificial Analysis
                </a>
              </>
            )}
          </small>
        )}
      </div>
      {saved && !said?.bad ? null : (
        <div className="m-key">
          <input type="password" autoComplete="off" spellCheck={false} aria-label="Artificial Analysis key" placeholder="Paste the key, if you have one" value={key} onChange={(e) => setKey(e.target.value)} />
          <button type="submit" className="m-done" disabled={busy || !key.trim()}>
            {busy ? "Trying…" : "Save"}
          </button>
        </div>
      )}
    </form>
  );
}

export function Tour({ first, models, config, onEnd }: { first: FirstRun; models: ModelsResponse; config: SwarmConfig; onEnd: () => void }) {
  const host = useHost();
  const at = useInspectorUi((s) => s.tourAt);
  const setTour = useInspectorUi((s) => s.setTour);
  const leaveTour = useInspectorUi((s) => s.leaveTour);
  const scope = useInspectorUi((s) => s.scope);
  const setScope = useInspectorUi((s) => s.setScope);
  const { save, failed } = useSave(config);
  const scroll = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);

  // T3 Code itself knows at once; a page in the browser goes by what the server read.
  const usage = host.usage?.names ?? (host.Follow ? "" : first.usage.join(" and "));
  // What was open when this began, so a step doesn't vanish the moment it is done.
  const [began] = useState({ usage, t3: first.workflows === false || !!usage });
  const steps = stepsFor(began.t3);
  const here = placeOf(steps, at);
  const step = steps[here]!;
  const waiting = (step === "t3" && (first.workflows === false || !!usage)) || (step === "go" && first.workflows === false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- looks whether the user has switched it on in T3 Code
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void refreshFirstRun().catch(() => {}), 2000);
    return () => clearInterval(timer);
  }, [waiting]);

  const proposed = suggest(first);
  const shown = mergeConfig<SwarmConfig>(config, proposed);
  const usable = usableModels(models, shown);
  const missing = usable.length ? emptyRoles(shown, usable) : [];
  const now = reviewersNow(shown, usable);
  const reviewers = (picked ?? now).filter((m) => usable.some((u) => slug(u.id) === m));
  const pool = usable.map((m) => slug(m.id));
  const front = [...now, ...pool.filter((m) => !now.includes(m))];
  const listed = all ? front : front.slice(0, Math.max(6, now.length));

  const go = (to: number) => {
    setTour("open", steps[to]);
    scroll.current?.scrollTo(0, 0);
  };
  const tap = (partial: DeepPartial<SwarmConfig>) => {
    // From here on it isn't new any more, also after a reload.
    setTour("open", step);
    save(partial);
  };
  const next = () => {
    if (step === "go") {
      setTour("done");
      return onEnd();
    }
    if (step === "t3") void refreshModels().catch(() => {});
    if (step === "habits" && proposed.effort) save({ effort: proposed.effort });
    // Only a saved pick counts as the user's own, so this one is saved even when nothing was changed.
    if (step === "reviewers" && reviewers.length && (picked || !reviewersPicked(first, config))) save({ roles: { reviewer: reviewers } });
    go(here + 1);
  };
  const skip = () => {
    leaveTour();
    onEnd();
  };

  const workflows = (
    <Todo done={first.workflows === true} name="Workflows" why="Needed: MnM runs as a T3 Code workflow." steps="In T3 Code: Settings → Labs → Workflows → turn it on." button={host.openLabs && { label: "Open T3 settings", onClick: host.openLabs }} />
  );
  const ask = PARTS[0]!;
  const connected = models.providers.filter((p) => (p.enabled || p.id in config.providers) && (p.quota || models.models.some((m) => providerOf(m) === p.id)));
  const team = connected.map((p) => ({ id: p.id, on: config.providers[p.id] !== false }));
  const says = step === "go" && first.workflows === false ? { title: "Almost ready", text: "Switch on Workflows first. Then ask MnM in your chat." } : SAYS[step];
  return (
    <section
      className="m-tour"
      aria-label="Set up MnM"
      onKeyDown={(e) => {
        if (e.key === "Escape") skip();
      }}
    >
      <div className="m-marks">
        <span role="img" aria-label={isIntro(step) ? `About MnM, ${here + 1} of ${INTRO.length}` : `Setup, step ${here - INTRO.length + 1} of ${steps.length - INTRO.length}`}>
          {steps.map((s, i) => (
            <i key={s} data-on={i <= here || undefined} data-intro={isIntro(s) || undefined} />
          ))}
        </span>
        {step === "go" ? null : (
          <button type="button" className="m-link tight" onClick={skip}>
            Skip
          </button>
        )}
      </div>
      <div ref={scroll} className="m-scroll">
        <div aria-live="polite" className="m-says">
          <h3 key={step} className="m-q m-rise">
            {says.title}
          </h3>
          <p className="m-sub">{says.text}</p>
        </div>
        {failed ? (
          <p role="alert" className="m-err">
            That change wasn't saved. Try again.
          </p>
        ) : null}
        <div key={step} className="m-rise">
          {isIntro(step) ? <Intro step={step} /> : null}
          {step === "t3" ? (
            <div className="m-list">
              {first.workflows === null ? null : workflows}
              {began.usage ? (
                <Todo
                  done={!usage}
                  name="See your limits"
                  why="So MnM never picks an AI that is nearly out."
                  steps={host.usage ? `T3 Code asks if MnM may read the usage of ${usage}.` : `In T3 Code: Settings → Providers → ${usage} → Usage access → turn it on.`}
                  button={host.usage ? { label: "Allow", onClick: host.usage.ask } : host.openLabs && { label: "Open T3 settings", onClick: openProviders }}
                />
              ) : null}
            </div>
          ) : null}

          {step === "ais" ? (
            <>
              <TeamPicture team={team} />
              <Group name="Connected in T3 Code" info={providersInfo(config.quotaFloor)} />
              <div className="m-list">
                {connected.map((p) => {
                    const n = models.models.filter((m) => providerOf(m) === p.id).length;
                    return (
                      <div key={p.id} className="m-row">
                        <AiLogo model={p.id} size={34} />
                        <span className="grow">
                          {p.name}
                          <small>{n ? `${n} ${n === 1 ? "model" : "models"}` : p.note}</small>
                        </span>
                        {p.quota ? <Gauge percent={Math.round(p.quota.left)} /> : null}
                        <Switch on={config.providers[p.id] !== false} label={p.name} onChange={(v) => tap({ providers: { [p.id]: v } })} />
                      </div>
                    );
                  })}
                {models.models.some((m) => m.free) ? (
                  <div className="m-row">
                    <div className="grow">
                      <Name name="Free models" info={FREE_INFO} />
                      <small>May train on your code</small>
                    </div>
                    <Switch on={shown.freeModels} label="Free models" onChange={(freeModels) => tap({ freeModels })} />
                  </div>
                ) : null}
              </div>
              {missing.length ? (
                <p role="status" className="m-err">
                  {`None of these may be used for the ${missing.join(" or the ")} yet. Switch on another one, or allow more later in Settings, under Models per role.`}
                </p>
              ) : null}
              {usable.length ? null : (
                <p role="status" className="m-err">
                  {models.models.length ? "Nobody is left to do the work. Leave at least one on." : "No AI is connected yet. Add one in T3 Code, under Settings > Providers."}
                </p>
              )}
            </>
          ) : null}

          {step === "reviewers" ? (
            <>
              <CheckPicture who={pair(reviewers)} />
              <Group name="Reviewers" info={REVIEWERS_INFO} />
              <div className="m-picks">
                {listed.map((m) => (
                  <button key={m} type="button" role="checkbox" aria-checked={reviewers.includes(m)} className="m-pick" disabled={reviewers.length === 1 && reviewers.includes(m)} onClick={() => setPicked(reviewers.includes(m) ? reviewers.filter((x) => x !== m) : [...reviewers, m])}>
                    <AiLogo model={m} size={34} />
                    {modelName(m)}
                  </button>
                ))}
              </div>
              {front.length > listed.length || all ? (
                <button type="button" className="m-link" onClick={() => setAll(!all)}>
                  {all ? "Show fewer" : `Show ${front.length - listed.length} more`}
                </button>
              ) : null}
              <p role="status" className="m-note">
                {!reviewers.length ? "Pick at least one. Somebody has to check the work." : companies(reviewers) > 1 ? null : companies(pool) > 1 ? "That is one company. Add one from another." : "Only one company is on. A second one checks better."}
              </p>
            </>
          ) : null}

          {step === "habits" ? (
            <>
              <AnswerPicture simple={config.simple !== false} />
              <Group name="For you" />
              <div className="m-list">
                <Habit icon={<MessageSquareTextIcon className="lead" />} name="Explain it simply" says="Short, no jargon. Details are one tap away" on={config.simple !== false} onChange={(simple) => tap({ simple })} />
                <Habit icon={<PresentationIcon className="lead" />} name="Show & Tell" says="A report in pictures: what changed, and why" on={config.showAndTell !== false} onChange={(showAndTell) => tap({ showAndTell })} />
                <Habit icon={<CircleHelpIcon className="lead" />} name={ask.name} says="One at a time. No answer? Then the team decides" on={config.ask ?? true} onChange={(v) => tap(ask.set(v) as DeepPartial<SwarmConfig>)} />
                <Habit icon={<RefreshCwIcon className="lead" />} name="Update by itself" says="New versions come in on their own" on={config.autoUpdate !== false} onChange={(autoUpdate) => tap({ autoUpdate })} />
              </div>
              {config.contribute ? (
                <>
                  <Group name="For everyone" info={CONTRIBUTE_INFO} />
                  <div className="m-list">
                    <Habit icon={<HeartHandshakeIcon className="lead" />} name="Share MnM reports" says="Review each report before it goes on public GitHub under your name. No clones, tests or extra AI jobs" on={config.contribute !== "off"} onChange={(v) => tap({ contribute: v ? "ask" : "off" })} />
                  </div>
                </>
              ) : null}
              {first.scoresKey && !keyed ? null : keyed ? (
                <div className="m-list after">
                  <ScoresKey saved={first.scoresKey} />
                </div>
              ) : (
                <button type="button" className="m-link" onClick={() => setKeyed(true)}>
                  Optional: add a free Artificial Analysis key so MnM can compare more models
                </button>
              )}
            </>
          ) : null}

          {step === "tabs" ? (
            <div className="m-list" role="radiogroup" aria-label="Which jobs do you see?">
              {SCOPES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  role="radio"
                  aria-checked={scope === s.value}
                  className="m-row m-choice"
                  onClick={() => {
                    setTour("open", step);
                    setScope(s.value);
                  }}
                >
                  <span className="grow">
                    {s.name}
                    <small>{s.says}</small>
                  </span>
                  <CheckIcon className="m-tick" />
                </button>
              ))}
            </div>
          ) : null}

          {step === "go" ? (
            <>
              <TeamPicture team={team.filter((t) => t.on)} ready={first.workflows !== false} />
              {first.workflows === false ? <div className="m-list before">{workflows}</div> : null}
              <Examples />
            </>
          ) : null}
        </div>
      </div>
      <div className="m-turn">
        {here ? (
          <button type="button" className="m-btn" aria-label="Back" onClick={() => go(here - 1)}>
            <ChevronLeftIcon aria-hidden />
          </button>
        ) : null}
        <button type="button" className="m-btn main" onClick={next}>
          {step === "go" ? "Done" : step === INTRO.at(-1) ? "Set it up" : "Next"}
        </button>
      </div>
    </section>
  );
}
