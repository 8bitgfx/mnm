// The small card in the corner in which an agent asks for something: an icon, one line, why, and the buttons. It covers nothing in the middle, takes no focus, and the cross puts it away.
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface Placed {
  /** How many wait after this one. */
  readonly more?: number;
  /** Puts it away without an answer: it goes on waiting in the menu. Without this it isn't in the corner but in a list. */
  readonly onLater?: (() => void) | undefined;
}

export function Asking({ icon, title, why, by, more = 0, onLater, children }: Placed & { icon: ReactNode; title: string; why: string; by: string; children: ReactNode }) {
  return (
    <section className={onLater ? "m-asking m-corner" : "m-asking"} data-mnm="" role={onLater ? "dialog" : "group"} aria-label={`${by}: ${title}`}>
      <span className="m-asking-icon" aria-hidden>
        {icon}
      </span>
      <div className="m-asking-in">
        <p className="m-asking-title">{title}</p>
        <p className="m-asking-why">{why}</p>
        {children}
        <p className="m-asking-by">{more ? `${by} · ${more} more` : by}</p>
      </div>
      {onLater ? (
        <button type="button" className="m-asking-x" aria-label="Later" title="Later. It stays in the menu" onClick={onLater}>
          <XIcon />
        </button>
      ) : null}
    </section>
  );
}
