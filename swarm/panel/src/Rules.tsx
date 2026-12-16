// What the user wants kept in every run of one project, in their own words: see them, add one, take one away.
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { api, ApiError } from "./api";
import { Group } from "./Choices";
import { folderName, useHost } from "./host";
import { useDraft, useInspectorUi } from "./store";
import type { Rule } from "./types";
import { intoView } from "./ui";
import { useMountEffect } from "./useMountEffect";

const INFO = { text: "Say it once and every AI hears it in every run of this project. What you tell an AI with \"Always\" on lands here too, and so do sentences that start with \"always\", \"never\" or \"from now on\"." };

export function Rules({ onChooseProject }: { onChooseProject: () => void }) {
  const chosen = useInspectorUi((s) => s.project);
  const { current } = useHost();
  const project = chosen ?? current;
  return project ? <List key={project} project={project} onChooseProject={onChooseProject} /> : <NoProject text="Rules belong to a project. Choose a project first." onChoose={onChooseProject} />;
}

function NoProject({ text, onChoose }: { text: string; onChoose: () => void }) {
  return (
    <>
      <Group name="Your rules" info={INFO} />
      <div className="m-list">
        <div className="m-row">
          <span className="grow">
            <small>{text}</small>
          </span>
          <button type="button" className="m-done" onClick={onChoose}>
            Choose
          </button>
        </div>
      </div>
    </>
  );
}

function List({ project, onChooseProject }: { project: string; onChooseProject: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [rules, setRules] = useState<ReadonlyArray<Rule>>([]);
  const [text, setText] = useDraft(`rule ${project}`);
  const [error, setError] = useState("");
  const [noGit, setNoGit] = useState(false);
  const show = async (ask: Promise<{ rules: ReadonlyArray<Rule> }>, failed: string) => {
    try {
      setRules((await ask).rules);
      setError("");
      return true;
    } catch (e) {
      // Only git projects have a notebook for rules.
      if (!failed && e instanceof ApiError && e.status === 400) setNoGit(true);
      setError(e instanceof Error && failed ? e.message : failed);
      return false;
    }
  };
  useMountEffect(() => void show(api.rules(base, project), ""));
  const add = async () => {
    if (text.trim() && (await show(api.addRule(base, project, text.trim()), "That wasn't saved. Try again."))) setText("");
  };
  if (noGit) return <NoProject text={`Rules belong to a git project, and ${folderName(project)} isn't one. Choose another one.`} onChoose={onChooseProject} />;
  return (
    <>
      <Group name={`Your rules for ${folderName(project)}`} info={INFO} />
      {rules.length ? (
        <div className="m-list" style={{ marginBottom: 10 }}>
          {rules.map((r) => (
            <div key={r.id} className="m-row">
              <span className="grow" style={{ overflowWrap: "anywhere" }}>
                {r.text}
              </span>
              <button type="button" className="m-icon" aria-label={`Remove: ${r.text}`} onClick={() => void show(api.removeRule(base, project, r.id), "That didn't work. Try again.")}>
                <XIcon />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <form
        className="m-box"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <textarea
          rows={1}
          aria-label="A new rule"
          placeholder="Always ask before adding a package"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void add();
          }}
        />
        <button type="submit" className="m-send" aria-label="Add this rule" disabled={!text.trim()}>
          <PlusIcon />
        </button>
      </form>
      {error ? (
        <p key={error} role="alert" className="m-err" ref={intoView}>
          {error}
        </p>
      ) : null}
    </>
  );
}
