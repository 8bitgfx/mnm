// MnM takes the whole computer only while nobody uses it, and when it can't tell it holds back.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { look, macSays, mood, moodOf, windowsSays } from "../mnm/computer/presence.mjs";
import { folder } from "./helpers.mjs";

delete process.env.MNM_PRESENCE; // shard.mjs sets it for the other tests
process.env.MNM_HOME = folder({});
const file = path.join(process.env.MNM_HOME, "presence.json"), saw = (mood, ago) => fs.writeFileSync(file, JSON.stringify({ at: Date.now() - ago, mood }));

test("away, here and battery, from what Windows and macOS say", () => {
  const win = (s) => moodOf(windowsSays(s));
  assert.deepEqual([win("41436 1 0\r\n"), win("12 5 0"), win("900 3 0"), win("900 5 1"), win(""), win("denied")], ["away", "here", "here", "battery", "here", "here"]);
  assert.equal(moodOf(macSays('  "HIDIdleTime" = 900000000000', "Now drawing from 'AC Power'")), "away");
  assert.equal(moodOf(macSays('  "HIDIdleTime" = 900000000000', "Now drawing from 'Battery Power'")), "battery");
  assert.equal(moodOf(macSays("", "")), "here");
});

test("what was seen counts for minutes only, and nonsense is no reason to take everything", () => {
  assert.equal(mood(), "here");
  saw("away", 1000); assert.equal(mood(), "away");
  saw("away", 6 * 60000); assert.equal(mood(), "here");
  saw("away", -60000); assert.equal(mood(), "here");
  saw("toString", 0); assert.equal(mood(), "here");
  try { process.env.MNM_PRESENCE = "away"; assert.equal(mood(), "away"); } finally { delete process.env.MNM_PRESENCE; }
});

test("this computer can be asked, and is asked once a minute", async () => {
  fs.rmSync(file); await look();
  const seen = fs.readFileSync(file, "utf8"); assert.match(JSON.parse(seen).mood, /^(away|here|battery)$/);
  await look(); assert.equal(fs.readFileSync(file, "utf8"), seen);
});
