// kit long: one call for a long command, and the command goes on when nobody waits for it any more.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { KIT } from "../mnm/kit/kit.mjs";
import { folder } from "./helpers.mjs";

const dir = folder({ "slow.mjs": "setTimeout(() => { console.log('best 42'); process.exit(Number(process.argv[2] ?? 0)); }, 2500);\n" }), env = { ...process.env, MNM_HOME: folder({}), MNM_CHECKS: "9", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0" };
const kit = (...a) => { const r = spawnSync(process.execPath, [KIT, ...a], { cwd: dir, env, encoding: "utf8", timeout: 60000 }); return { code: r.status, out: r.stdout + r.stderr }; };

test("it answers once with the result, and with how it ended", () => {
  const good = kit("long", "--", "node", "slow.mjs"), bad = kit("long", "--", "node", "slow.mjs", "3");
  assert.match(good.out, /best 42[^]*\[exit 0/); assert.equal(good.code, 0);
  assert.match(bad.out, /\[exit 3/); assert.equal(bad.code, 1);
});

test("a wait that was too short is taken up again, and a wrong id starts nothing", () => {
  const first = kit("long", "--for", "0.01", "--", "node", "slow.mjs"), id = /wait on: kit long (\w+)/.exec(first.out)?.[1];
  assert.ok(id, first.out); assert.doesNotMatch(first.out, /best/);
  assert.match(kit("long", id).out, /best 42[^]*\[exit 0/);
  assert.match(kit("long", "lzzz9").out, /which one to wait for/);
});
