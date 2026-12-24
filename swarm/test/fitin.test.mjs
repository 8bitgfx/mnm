// MnM's place in a server that is there already: it looks like the rest, touches nothing else, and its tags are known by their ids whatever people call them.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ensureRoom } from "../mnm/chat/bot.mjs";
import { ourTags } from "../mnm/chat/discord.mjs";
import { checked, fitIn, plainly } from "../mnm/chat/fitin.mjs";
import { discordBot } from "../mnm/chat/gateway.mjs";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import * as refs from "../mnm/tasks/refs.mjs";
import { fakeDiscord } from "./fake-discord.mjs";
import { as, people } from "./people.mjs";

const d = await fakeDiscord();
after(() => d.close());
const ANN = { id: "900000000000000001", username: "ann", global_name: "Ann" };
const bot = (server, name = "Ann's MnM") => { const a = d.app({ name, owner: ANN }); d.join(a, server); return discordBot({ token: a.token, server, me: { id: ANN.id, name: "Ann" }, base: d.base }); };
const GERMAN = { open: ["Offen", "🟢"], taken: ["In Arbeit", "🔨"], handed: ["Fertig", "📬"], merged: ["Drin", "✅"], stopped: ["Gestoppt", "⛔"] }, tags = Object.fromEntries(Object.entries(GERMAN).map(([k, [name, emoji]]) => [k, { name, emoji }]));
/** What the AI is asked, with its answer. */
const ai = (output) => { const o = { asked: [], t3: async () => "[]", config: DEFAULTS, pick: async () => ({ id: "x", model: "m" }), ask: async (m, prompt) => { o.asked.push(prompt); if (output instanceof Error) throw output; return { output }; } }; return o; };

test("the AI chooses, code makes it, and what was there stays as it was", async () => {
  const server = d.server({ name: "Werkstatt" }), group = d.channel(server, { type: 4, name: "Arbeit" }), secret = d.channel(server, { type: 4, name: "Chefs", permission_overwrites: [{ id: server, type: 0, allow: "0", deny: String(1n << 10n) }] });
  d.channel(server, { name: "💬｜plausch", parent_id: group.id, topic: "Alles" }); d.channel(server, { name: "geheim", parent_id: secret.id, permission_overwrites: [{ id: server, type: 0, allow: "0", deny: String(1n << 10n) }] });
  const before = JSON.stringify([...d.channels.values()].filter((c) => c.guild_id === server)), chat = bot(server), p = people(["ann"]);
  const o = ai({ name: "🤖｜mnm-aufgaben", about: "Hier liegen die Aufgaben.", group: group.id, tags });
  const made = await as(p.ann, (root) => ensureRoom(root, refs.me(), chat, { refs, fit: (c) => fitIn(c, { root, ...o }) })), c = d.channels.get(made.room);
  assert.match(o.asked[0], /plausch/); assert.doesNotMatch(o.asked[0], /geheim|Chefs/, "what only some may see isn't shown to an AI");
  assert.deepEqual([c.name, c.parent_id, c.topic.split("\n")[0]], ["🤖｜mnm-aufgaben", group.id, "Hier liegen die Aufgaben."]);
  assert.deepEqual(c.available_tags.map((t) => [t.name, t.emoji_name, t.moderated]), Object.values(GERMAN).map(([n, e]) => [n, e, true]));
  assert.equal(JSON.stringify([...d.channels.values()].filter((x) => x.guild_id === server && x.id !== c.id)), before);
  // The ids are in the repository, so another person's bot knows them too, also after somebody named one anew.
  const room = await as(p.ann, (root) => refs.room(root));
  assert.deepEqual(room.tags, Object.fromEntries(Object.keys(GERMAN).map((k, i) => [k, c.available_tags[i].id])));
  c.available_tags[1].name = "Läuft"; c.available_tags.reverse();
  const ben = bot(server, "Ben's MnM"); ben.know(room.room, room.tags);
  const ref = await ben.post(room.room, { title: "Eins (abc234)", text: "x", state: "open", buttons: [] });
  assert.deepEqual(d.tags(ref.thread), ["Offen"]); await ben.tag(ref, "taken"); assert.deepEqual(d.tags(ref.thread), ["Läuft"]);
  const again = await as(p.ann, () => chat.makeRoom({ name: "mnm-x", marker: /mnm:(\S+)/.exec(c.topic)[1] }));
  assert.equal(again.room, c.id); assert.equal(c.available_tags.length, 5, "found again, without a second set of tags");
});

test("a forum from before the ids: its tags are found by name, or by the order they were made in", () => {
  const t = (id, name, moderated = true) => ({ id, name, moderated });
  assert.deepEqual(ourTags([t("9", "Idea", false), t("1", "Open"), t("2", "merged")]), { open: "1", merged: "2" });
  assert.deepEqual(ourTags([t("9", "Idea", false), ...["1", "2", "3", "4", "5"].map((x) => t(x, `n${x}`))]), { open: "1", taken: "2", handed: "3", merged: "4", stopped: "5" });
  assert.deepEqual(ourTags([t("1", "Neu"), t("2", "Open")], { open: "1" }), { open: "1" }); assert.deepEqual(ourTags([t("9", "Idea")]), {});
});

test("without an AI, or with nonsense from it, plain rules do it", async () => {
  const at = { groups: [{ id: "1", name: "Info" }, { id: "2", name: "Our projects" }], channels: [{ name: "📢・news", kind: "text", group: "1" }, { name: "💬・chat", kind: "text", group: null }, { name: "Voice", kind: "voice", group: null }] };
  const plain = plainly(at, "shop");
  assert.deepEqual([plain.name, plain.group, plain.tags.open], ["🤖・mnm-shop", "2", { name: "Open", emoji: "🟢" }]);
  assert.equal(plainly({ groups: [], channels: [{ name: "general", kind: "text" }, { name: "dev", kind: "text" }] }, "shop").name, "mnm-shop");
  assert.deepEqual(checked({ name: "news", about: "see https://x.y", group: "77", tags: { ...tags, open: { name: "Drin", emoji: "x" } } }, at, plain), plain);
  assert.equal(checked({ name: "📢・NEWS" }, at, plain).name, plain.name); assert.equal(checked({ name: "🤖・mnm @everyone" }, at, plain).name, "🤖・mnm-everyone");
  assert.deepEqual(checked(null, at, plain), plain);
  const chat = { chat: "discord", layout: async () => at };
  assert.deepEqual(await fitIn(chat, { root: "/shop", ...ai(new Error("away")) }), plain);
  assert.equal(await fitIn({ chat: "slack", layout: async () => { throw new Error("no"); } }, { root: "/shop", ...ai({}) }), null);
});

test("a group that is gone or full by now is no reason to fail", async () => {
  // Made by a program that ended before it wrote down the tags: found again with them, not made twice.
  const again = d.server(), look = { name: "mnm-x", tags: { open: { name: "Offen" }, taken: { name: "Dran" } } }, one = await bot(again).makeRoom({ name: "mnm-x", marker: "xxx", style: look }), two = await bot(again).makeRoom({ name: "mnm-x", marker: "xxx", style: look });
  assert.deepEqual(two.tags, one.tags); assert.equal(two.room, one.room);
  const server = d.server(), chat = bot(server), made = await chat.makeRoom({ name: "mnm-a", marker: "aaa", style: { name: "mnm-a", group: "123456789012345678" } });
  assert.deepEqual([d.channels.get(made.room).type, d.channels.get(made.room).parent_id ?? null], [15, null]);
});
