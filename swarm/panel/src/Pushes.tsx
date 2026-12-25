// The questions that push: what MnM asks of every plan and answer so that it comes out better, faster or cheaper. The user can change the list.
import { MAX_PUSHES, PUSH_LENGTH, PUSHES } from "../../mnm/agents/pushes.mjs";
import { Fold } from "./Fold";
import { Lines } from "./Lines";
import { useDraft } from "./store";

const SAYS = "The Lead answers each one once, before the work starts, and takes one at most, only when you would notice the gain. Small jobs skip them. They count for every project, in jobs where the Questioner takes part.";

export function Pushes({ list, onSave }: { list: ReadonlyArray<string>; onSave: (list: string[]) => void }) {
  const [text, setText] = useDraft("push"), said = text.trim(), full = list.length >= MAX_PUSHES;
  return (
    <Fold name="Questions that push" count={String(list.length || "None")}>
      {() => (
        <>
      <p className="m-note left">{SAYS}</p>
      <Lines
        items={list.map((q) => ({ id: q, text: q }))}
        label="A new question"
        add="Add this question"
        placeholder={full ? `That is the most: ${MAX_PUSHES}. Remove one first.` : "What would half the code look like?"}
        max={PUSH_LENGTH}
        text={text}
        onText={setText}
        onAdd={() => {
          if (!said || full) return;
          if (!list.includes(said)) onSave([...list, said]);
          setText("");
        }}
        onRemove={(q) => onSave(list.filter((x) => x !== q))}
      />
      {list.join("\n") === PUSHES.join("\n") ? null : (
        <button type="button" className="m-link" onClick={() => onSave([...PUSHES])}>
          Back to the standard questions
        </button>
      )}
        </>
      )}
    </Fold>
  );
}
