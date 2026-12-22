// A list of sentences of the user's own: each with a cross to take it away, and a box under them to add one.
import { PlusIcon, XIcon } from "lucide-react";

export function Lines({ items, label, add, placeholder, max, text, onText, onAdd, onRemove }: {
  items: ReadonlyArray<{ readonly id: string; readonly text: string }>;
  label: string;
  add: string;
  placeholder: string;
  max?: number;
  text: string;
  onText: (text: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <>
      {items.length ? (
        <div className="m-list" style={{ marginBottom: 10 }}>
          {items.map((r) => (
            <div key={r.id} className="m-row">
              <span className="grow" style={{ overflowWrap: "anywhere" }}>
                {r.text}
              </span>
              <button type="button" className="m-icon" aria-label={`Remove: ${r.text}`} onClick={() => onRemove(r.id)}>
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
          onAdd();
        }}
      >
        <textarea
          rows={1}
          maxLength={max}
          aria-label={label}
          placeholder={placeholder}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onAdd();
          }}
        />
        <button type="submit" className="m-send" aria-label={add} disabled={!text.trim()}>
          <PlusIcon />
        </button>
      </form>
    </>
  );
}
