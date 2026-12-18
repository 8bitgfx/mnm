import assert from "node:assert/strict";
import { test } from "node:test";
import { fresh, KEYS, load } from "./help.mjs";

// P7: "returns string values for VITEST_MAX_WORKERS, ... and GOMAXPROCS". Contract: "w = Math.max(1, Math.floor(workers))"
test("P7 every runner gets its limit as text, and never less than one", () => fresh({}, async () => {
  const { runnerEnv } = await load("cap");
  for (const [w, v] of [[3, "3"], [0, "1"], [-4, "1"], [0.5, "1"], [2.9, "2"]]) {
    assert.deepEqual({ ...runnerEnv(w, {}) }, Object.fromEntries(KEYS.map((k) => [k, v])), String(w));
  }
}));

// P7: "skips keys already set to non-empty strings in baseEnv, and does not mutate baseEnv"
test("P7 what the user set stays, what is empty is filled in, and their environment is left alone", () => fresh({}, async () => {
  const { runnerEnv } = await load("cap");
  const mine = Object.freeze({ VITEST_MAX_WORKERS: "12", GOMAXPROCS: "0", JEST_WORKERS: "", SECRET: "x" });
  const env = runnerEnv(2, mine);
  assert.deepEqual(Object.keys(env).sort(), KEYS.filter((k) => !["VITEST_MAX_WORKERS", "GOMAXPROCS"].includes(k)).sort(), "only its own keys");
  assert.equal(env.JEST_WORKERS, "2");
  process.env.CARGO_BUILD_JOBS = "6";
  const before = { ...process.env }, now = runnerEnv(2);
  assert.equal(now.CARGO_BUILD_JOBS, undefined);
  assert.equal(now.RUST_TEST_THREADS, "2");
  assert.deepEqual({ ...process.env }, before);
  now.RUST_TEST_THREADS = "99";
  assert.equal(runnerEnv(2).RUST_TEST_THREADS, "2", "a new object every time");
}));
