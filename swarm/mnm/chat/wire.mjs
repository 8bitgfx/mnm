// One WebSocket that comes back by itself: growing, uneven pauses, notices a dead line, and never has two open at once.

const text = (e) => String(e?.message || e || "").slice(0, 200);

/**
 * url: an address, or a function that gets one (a thrown error with code "refused" ends it, any other is tried again, after its `wait` ms at the earliest).
 * open(ws): the line stands. message(data, ws): what came, read from JSON, or the text itself when it isn't JSON.
 * state("up"|"down"|"refused", why): only when it changes. "refused": it won't be tried again.
 * greets: the other side says when we are really in, so the caller calls up(). Without it, open is up.
 * closed({ code, reason }): may say { refused: "why" } to give up, or { now: true } to come back at once.
 * ping: { every, send }: sends that when it is time; a line on which nothing at all came since the last one is dead.
 * pause: { first, most, steady, patience } in ms. A line that stood for `steady` starts again with short pauses; `patience`: how long opening, and the greeting, may take.
 * Gives { send(obj or text) -> whether it went out, up(), again(why, code), refuse(why), close(), open }.
 */
export function wire({ url, open, message, state, greets = false, closed, ping, pause = {}, Socket = globalThis.WebSocket }) {
  const { first = 1000, most = 60000, steady = 30000, patience = 20000 } = pause;
  let ws = null, over = false, tries = 0, since = 0, said = "", timer, beat, heard = true;
  const later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
  const say = (now, why = "") => { if (said !== now) { said = now; state?.(now, why); } };

  // Forgets a line first and closes it then: a dead one may take minutes to say it is closed, and what it still says is nobody's business.
  const leave = (code) => {
    clearTimeout(timer); clearInterval(beat);
    const old = ws; ws = null;
    try { old?.close(code); } catch { /* not open yet, or a code it doesn't take */ try { old.close(); } catch { /* gone already */ } }
  };
  const refuse = (why) => { over = true; leave(1000); say("refused", why); };
  const retry = (why, now, wait = 0) => {
    if (over) return;
    if (since && Date.now() - since >= steady) tries = 0;
    since = 0;
    say("down", why);
    if (over) return; // whoever heard "down" closed it
    // Also "at once" gets a pause when it has just been tried: the other side may say so again and again.
    const ms = now && !tries ? 0 : Math.min(most, first * 2 ** Math.min(tries, 20)) * (0.5 + Math.random() / 2);
    tries++;
    timer = later(dial, Math.max(ms, Math.min(wait, 86400000)));
  };
  const up = () => { if (ws && !since) { clearTimeout(timer); since = Date.now(); say("up"); } };

  async function dial() {
    let at;
    try { at = typeof url === "function" ? await url() : url; } catch (e) { if (over) return; return e?.code === "refused" ? refuse(text(e)) : retry(text(e), false, e?.wait); }
    if (over) return;
    let mine;
    try { mine = new Socket(at); } catch { return retry("The address of the connection isn't one."); } // its own words would show the address, and that may hold a key
    ws = mine; heard = true;
    timer = later(() => { leave(4000); retry("The connection took too long to open."); }, patience);
    mine.onopen = () => {
      if (ws !== mine) return mine.close();
      if (ping) { beat = setInterval(() => { if (!heard) return again("The connection was dead."); heard = false; send(ping.send); }, ping.every); beat.unref?.(); }
      open?.(mine);
      if (!greets) up();
    };
    mine.onmessage = ({ data }) => {
      if (ws !== mine || typeof data !== "string") return;
      heard = true;
      let got = data;
      try { got = JSON.parse(data); } catch { /* plain text, such as "pong" */ }
      try { message?.(got, mine); } catch { /* one bad message doesn't cost the line */ }
    };
    mine.onerror = () => {}; // a close comes after it
    mine.onclose = ({ code, reason }) => {
      if (ws !== mine) return;
      leave();
      const then = closed?.({ code, reason });
      if (then?.refused) refuse(then.refused); else retry(`The connection closed (${code}).`, then?.now);
    };
  }
  /** Drops the line and comes back, soon. `code`: said to the other side. */
  function again(why = "The connection starts again.", code = 4000) { if (over || !ws) return; leave(code); retry(why, true); }
  function send(data) {
    if (ws?.readyState !== 1) return false;
    try { ws.send(typeof data === "string" ? data : JSON.stringify(data)); return true; } catch { return false; }
  }
  dial();
  return { send, up, again, refuse: (why) => { if (!over) refuse(why); }, close() { over = true; leave(1000); }, get open() { return ws?.readyState === 1; } };
}
