// The Scout finds what was built and learned in the user's other projects, and only there.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { elsewhere, others } from "../mnm/kit/elsewhere.mjs";
import { dispute, write } from "../mnm/memory/notes.mjs";
import { repo, withHome } from "./helpers.mjs";

test("code and lessons from the other projects are found, each repository once, and never the project itself", async () => {
  const code = "/** Waits longer after each failure. */\nexport function retryRequest(url) { return url; }\n";
  const here = repo({ "a.js": code }), shop = repo({ "net.js": code }), run = (project) => `${JSON.stringify({ type: "start", project })}\n`;
  await withHome({ "runs/a.jsonl": run(here), "runs/b.jsonl": run(shop), "runs/c.jsonl": run(shop), "runs/d.jsonl": run(path.join(shop, "gone")) }, async () => {
    write(shop, { kind: "deadend", text: "Retry request without a pause made the limit worse", by: "the checks", run: "b", proven: true });
    write(shop, { kind: "goal", text: "Retry request for the secret launch", by: "the user", run: "b" });
    assert.deepEqual((await others(here)).map((d) => path.basename(d)), [path.basename(shop)]);
    dispute(shop, write(shop, { kind: "gotcha", text: "Retry request needs a proxy", by: "a builder", run: "b" }), "It works without", "a builder");
    const found = await elsewhere(here, "retry request"); // and nothing that turned out wrong
    assert.equal(found.length, 2);
    assert.match(found[0], new RegExp(`${path.basename(shop)}/net\\.js:2 .*retryRequest`));
    assert.match(found[1], /learned in .*without a pause/);
    assert.deepEqual(await elsewhere(here, "parse invoices"), []);
  });
});
