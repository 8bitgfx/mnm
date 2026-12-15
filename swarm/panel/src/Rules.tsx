// What the user wants kept in every run of one project, in their own words: see them, add one, take one away.
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { Group } from "./Choices";
import { folderName, useHost } from "./host";
import { useInspectorUi } from "./store";
import type { Rule } from "./types";
import { useMountEffect } from "./useMountEffect";

const INFO = { text: "Say it once and every AI hears it in every run of this project. What you tell an AI with \"Always\" on lands here too, and so do sentences that start with \"always\", \"never\" or \"from now on\"." };

export function Rules() {
  const chosen = useInspectorUi((s) => s.project);
  const { current } = useHost();
  const project = chosen ?? current;
  return project ? <List key={project} project={project} /> : null;
}

function List({ project }: { project: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [rules, setRules] = useState<ReadonlyArray<Rule>>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const show = async (ask: Promise<{ rules: ReadonlyArray<Rule> }>, failed: string) => {
    try {
      setRules((await ask).rules);
      setError("");
      return true;
    } catch (e) {
      setError(e instanceof Error && failed ? e.message : failed);
      return false;
    }
  };
  useMountEffect(() => void show(api.rules(base, project), ""));
  const add = async () => {
    if (text.trim() && (await show(api.addRule(base, project, text.trim()), "That wasn't saved. Try again."))) setText("");
  };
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
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </>
  );
}
