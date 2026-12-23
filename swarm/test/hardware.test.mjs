// Workers are told what the computer has, also when it has no graphics card.
import assert from "node:assert/strict";
import { test } from "node:test";
import { timeBox } from "../mnm/briefs.mjs";
import { cardsIn, hardware } from "../mnm/hardware.mjs";

const GB = 1024 ** 3, pc = { cores: 28, total: 32 * GB, free: 10 * GB };

test("threads, memory and cards are named, and what isn't there is left out", async () => {
  const gpus = cardsIn("NVIDIA GeForce RTX 5060 Ti, 16311, 14056\r\n");
  assert.equal((await hardware({ ...pc, gpus })).split(", an Apple")[0], "28 CPU threads, 32 GB memory (10 free now), NVIDIA GeForce RTX 5060 Ti with 16 GB (14 free now)");
  assert.deepEqual([cardsIn(""), cardsIn("No devices were found")], [[], []]);
  assert.match(await hardware({ ...pc, gpus: [] }), /^28 CPU threads, 32 GB memory \(10 free now\)/);
  assert.match(timeBox(45, "28 CPU threads"), /The computer: 28 CPU threads\. Use all of it/); assert.doesNotMatch(timeBox(45), /The computer/);
});
