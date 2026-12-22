// What the user wants kept in every run of one project, in their own words: see them, add one, take one away.
import { useState } from "react";

import { api, ApiError } from "./api";
import { Group } from "./Choices";
import { folderName, useHost } from "./host";
import { Lines } from "./Lines";
import { useDraft, useInspectorUi } from "./store";
import type { Rule } from "./types";
import { intoView } from "./ui";
import { useMountEffect } from "./useMountEffect";

const INFO = { text: "Every AI hears these in every job of this project. \"Always\" in a chat, and sentences with \"always\" or \"never\", land here too." };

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
      <Lines
        items={rules}
        label="A new rule"
        add="Add this rule"
        placeholder="Always ask before adding a package"
        text={text}
        onText={setText}
        onAdd={() => void add()}
        onRemove={(id) => void show(api.removeRule(base, project, id), "That didn't work. Try again.")}
      />
      {error ? (
        <p key={error} role="alert" className="m-err" ref={intoView}>
          {error}
        </p>
      ) : null}
    </>
  );
}
