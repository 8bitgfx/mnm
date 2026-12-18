// Markdown that AIs write, drawn as text: headings, lists, code and bold. No HTML from the text ever reaches the page.
import { useState, type ReactNode } from "react";

export type Block =
  | { readonly kind: "head"; readonly text: string }
  | { readonly kind: "para"; readonly text: string }
  | { readonly kind: "list"; readonly items: ReadonlyArray<string>; readonly numbered: boolean }
  | { readonly kind: "code"; readonly text: string };

/** The text in blocks. Pure. */
export function blocksOf(md: string): Block[] {
  const out: Block[] = [], lines = md.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "para", text: para.join(" ") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*```/.test(l)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) code.push(lines[i]!);
      out.push({ kind: "code", text: code.join("\n") });
    } else if (/^#{1,6}\s/.test(l)) {
      flush();
      out.push({ kind: "head", text: l.replace(/^#+\s*/, "").trim() });
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      flush();
      const numbered = /^\s*\d/.test(l), items: string[] = [];
      for (; i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i]!); i++) items.push(lines[i]!.replace(/^\s*([-*+]|\d+[.)])\s+/, "").trim());
      i--;
      out.push({ kind: "list", items, numbered });
    } else if (!l.trim()) flush();
    else para.push(l.trim());
  }
  flush();
  return out;
}

/** `code` and **bold** inside a line. */
function Inline({ text }: { text: string }) {
  const bits: ReactNode[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let at = 0;
  for (let m; (m = re.exec(text)); at = m.index + m[0].length) {
    if (m.index > at) bits.push(text.slice(at, m.index));
    bits.push(m[1] !== undefined ? <code key={m.index}>{m[1]}</code> : <b key={m.index}>{m[2]}</b>);
  }
  bits.push(text.slice(at));
  return <>{bits}</>;
}

/** Long text shows its start, and the rest on a tap. */
export function Md({ text, short = false }: { text: string; short?: boolean }) {
  const [open, setOpen] = useState(false);
  const long = short && (text.length > 600 || text.split("\n").length > 14);
  const blocks = blocksOf(text);
  if (!blocks.length) return null;
  return (
    <>
      <div className={`m-md${long && !open ? " cut" : ""}`}>
        {blocks.map((b, i) =>
          b.kind === "head" ? (
            <p key={i} className="m-md-head">
              <Inline text={b.text} />
            </p>
          ) : b.kind === "para" ? (
            <p key={i}>
              <Inline text={b.text} />
            </p>
          ) : b.kind === "code" ? (
            <pre key={i}>{b.text}</pre>
          ) : b.numbered ? (
            <ol key={i}>{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ol>
          ) : (
            <ul key={i}>{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ul>
          ),
        )}
      </div>
      {long ? (
        <button type="button" className="m-rest" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </button>
      ) : null}
    </>
  );
}
