// A person's own Discord bot: one line from this computer to Discord's gateway for the clicks and mentions, and REST for everything else.
import { api, invite, toEvent } from "./discord.mjs";
import { wire } from "./wire.mjs";

// Coming back with these would be refused again, and again.
const FATAL = {
  4004: "Discord doesn't accept this bot token. Make a new one on the bot's page at discord.com/developers and connect it again.",
  4010: "Discord refused the connection (shard).", 4011: "This bot is in too many servers for one connection. Make a bot of your own for MnM.",
  4012: "Discord no longer speaks this version. Update MnM.", 4013: "Discord refused what MnM asked for.", 4014: "Discord refused what MnM asked for.",
};
const LOST = [1000, 1001, 4003, 4007, 4009]; // closed for good: the session can't be taken up again
const MENTIONS = 1 << 9; // messages in the server. What they say is hidden from us, except in those that mention the bot
const LEFT = 20; // new sessions a day that stay untouched: a bot that uses up all gets its token reset

/** `me`: whose bot it is, { id, name }. `pause`: see wire(). The rest is for the tests. */
export function discordBot({ token, server, me = null, base, gatewayUrl, fetch, most, pause, Socket }) {
  const rest = api({ token, base, fetch, most, pause: pause?.first }), by = { by: me?.name };

  /** `again({ id, thread })`: a message that mentions the bot couldn't be looked at, though the line stayed up. missed() finds it. */
  function connect({ event, state, again }) {
    let ended = false;
    let session = null, seq = null, beat, heard = true, fails = 0, registered = false;
    const seen = new Set(), stop = () => { clearTimeout(beat); clearInterval(beat); };
    const beats = () => { heard = false; line.send({ op: 1, d: seq }); };
    const pulse = () => { if (heard) beats(); else { stop(); line.again("Discord stopped answering."); } };
    const address = (url) => { const u = new URL(url); u.search = "?v=10&encoding=json"; return u.href; };

    async function url() {
      if (session && fails++ < 2) return address(session.url);
      session = null; seq = null; fails = 0;
      if (gatewayUrl) return address(gatewayUrl);
      const g = await rest.gateway(), left = g.session_start_limit;
      if (left && left.remaining <= LEFT) throw Object.assign(new Error("This bot started too often today. Discord lets it in again later."), { wait: left.reset_after });
      return address(g.url);
    }

    function dispatch(t, d) {
      if (t === "READY") {
        session = { id: d.session_id, url: d.resume_gateway_url }; fails = 0;
        if (server && !d.guilds?.some((g) => g.id === server)) return line.refuse(`The bot isn't in this server. Invite it again: ${invite(d.application?.id ?? d.user.id, server)}`);
        line.up();
        // Buttons work without the commands, so a failure here waits for the next time.
        if (!registered) { registered = true; rest.register(d.application.id).catch(() => { registered = false; }); }
      } else if (t === "RESUMED") { fails = 0; line.up(); } else if (t === "INTERACTION_CREATE") {
        pass(toEvent(d));
      } else if (t === "MESSAGE_CREATE" && d.guild_id && (d.mentions?.length || d.mention_roles?.length)) look(d);
    }
    async function look(m) {
      for (let tries = 1; !ended; tries++) {
        try { return pass(await rest.mention(m, m.guild_id)); } catch (e) {
          if (e.code === "gone" || e.code === "refused") return;
          if (tries === 3) { try { again?.({ id: m.id, thread: m.channel_id }); } catch { /* the bot's own trouble */ } return; }
        }
        await new Promise((ok) => { setTimeout(ok, (pause?.first ?? 1000) * 2 ** tries).unref?.(); });
      }
    }
    function pass(e) {
      if (!e || (server && e.server !== server) || seen.has(e.id)) return;
      seen.add(e.id); if (seen.size > 500) seen.delete(seen.values().next().value);
      Promise.resolve().then(() => event(e)).catch(() => {}); // the bot says what went wrong; here nobody reads it
    }

    const line = wire({
      url, state, greets: true, pause, Socket,
      open() { stop(); heard = true; },
      message({ op, d, s, t }) {
        if (Number.isInteger(s)) seq = s;
        if (op === 0) dispatch(t, d);
        else if (op === 1) line.send({ op: 1, d: seq });
        else if (op === 11) heard = true;
        else if (op === 7) { stop(); line.again("Discord asked for a new connection."); } else if (op === 9) { stop(); if (d !== true) session = null; line.again("Discord ended the session."); } else if (op === 10) {
          stop();
          // The first one after a random part of the time, so that not all bots of the world beat at once.
          beat = setTimeout(() => { beats(); beat = setInterval(pulse, d.heartbeat_interval); beat.unref?.(); }, d.heartbeat_interval * Math.random());
          beat.unref?.();
          line.send(session ? { op: 6, d: { token: token.trim(), session_id: session.id, seq } } : { op: 2, d: { token: token.trim(), intents: MENTIONS, properties: { os: "mnm", browser: "mnm", device: "mnm" } } });
        }
      },
      closed({ code }) { stop(); if (LOST.includes(code)) session = null; return FATAL[code] ? { refused: FATAL[code] } : { now: true }; },
    });
    return () => { ended = true; stop(); line.close(); };
  }

  return {
    chat: "discord", server, me, connect,
    makeRoom: (room) => rest.makeRoom(server, room), layout: () => rest.layout(server), know: rest.know, idsOf: rest.idsOf, roomThere: rest.roomThere, post: (room, msg) => rest.post(room, msg, by), edit: (ref, msg) => rest.edit(ref, msg, by), say: (ref, msg, o) => rest.say(ref, msg, { ...o, ...by }),
    remove: rest.remove, tag: rest.tag, find: (room, task) => rest.find(server, room, task), cards: rest.cards, missed: (what) => rest.missed(server, what),
    respond: rest.respond, finish: (event, msg) => rest.finish(event, msg),
    whoami: () => rest.whoami(), servers: async () => (await rest.whoami()).servers,
  };
}
