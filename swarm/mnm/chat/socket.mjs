// A person's own Slack app: this computer opens the line itself (Socket Mode), so nothing of it has to be reachable from outside.
import { scrub } from "../basics/scrub.mjs";
import { api, toEvent } from "./slack.mjs";
import { wire } from "./wire.mjs";

const SEEN = 500, DIES = 15 * 60000, LOOK = 30000;
const clean = (msg) => ({ ...msg, ...(msg?.title && { title: scrub(msg.title) }), ...(msg?.text && { text: scrub(msg.text) }) });

/** `me`: whose app it is, { id, name }. `server`: the workspace; without it, known once it is connected. base, fetch, patience, pause, look and dies are for the tests. */
export function slackApp({ botToken, appToken, me = null, server = null, base, fetch, patience, pause, look = LOOK, dies = DIES }) {
  const bot = api({ token: botToken, owner: me?.id, base, fetch, patience }), app = api({ token: appToken, base, fetch, patience: 0 });
  const whoami = async () => {
    const w = await bot.whoami();
    if (server && w.server !== server) throw Object.assign(new Error("This Slack key belongs to another workspace. Connect Slack again."), { code: "refused" });
    server = w.server;
    return w;
  };

  function connect({ event, state }) {
    const seen = new Set();
    const isNew = (id) => {
      if (!id || seen.has(id)) return !id;
      seen.add(id); if (seen.size > SEEN) seen.delete(seen.values().next().value);
      return true;
    };
    let last = Date.now(), looked = last, self;
    const line = wire({
      pause, state, greets: true,
      // Every line has an address of its own, good once. A key Slack doesn't take ends it here: asking again changes nothing.
      url: async () => { self = (await whoami()).bot.id; return app.open(); },
      message(m, ws) {
        last = Date.now();
        if (m?.type === "hello") return line.up();
        if (m?.type === "disconnect") return m.reason === "link_disabled" ? line.refuse("Socket Mode is switched off in the Slack app's settings.") : line.again("Slack asked for a new connection.", 1000);
        if (!m?.envelope_id) return;
        ws.send(JSON.stringify({ envelope_id: m.envelope_id })); // first of all: after 3 s Slack shows the person an error, or sends it again
        const e = ["interactive", "slash_commands", "events_api"].includes(m.type) ? toEvent(m.payload, self) : null;
        // Both, because what is sent again may come in a new envelope.
        if (isNew(m.envelope_id) && e && e.server === server && isNew(e.id)) Promise.resolve().then(() => event(e)).catch(() => {}); // the bot says what went wrong; here nobody reads it
      },
    });
    // Slack's pings can't be seen from here, and a computer that slept may keep a dead line that looks open. So: a new one after a sleep, and when it was silent for long.
    const timer = setInterval(() => {
      const now = Date.now(), slept = now - looked > look * 3;
      looked = now;
      if (line.open && (slept || now - last > dies)) { last = now; line.again("The connection was silent for long.", 1000); }
    }, look);
    timer.unref?.();
    return () => { clearInterval(timer); line.close(); };
  }

  return {
    chat: "slack", me, connect, whoami, get server() { return server; },
    makeRoom: (room) => bot.makeRoom(server, room), layout: () => bot.layout(), roomThere: (room, o) => bot.roomThere(room, o), missed: (where) => bot.missed(where), find: (room, id) => bot.find(room, id), cards: (ref) => bot.cards(ref),
    post: (room, msg) => bot.post(room, clean(msg)), edit: (ref, msg) => bot.edit(ref, clean(msg)), say: (ref, msg, more) => bot.say(ref, clean(msg), more), remove: (ref) => bot.remove(ref),
    /** Slack has no tags. The state is in the first line of the post, which edit() sets. */
    tag: async () => {},
    respond: (event, reply) => bot.respond(event, clean(reply)), finish: (event, msg) => bot.finish(event, clean(msg)),
  };
}
