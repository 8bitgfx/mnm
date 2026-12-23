// The folders of swarm/mnm/ stay tidy: one level, each with a README, every name once, and nothing in it needs a file outside it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { filesIn } from "../mnm/basics/files.mjs";

const MNM = fileURLToPath(new URL("../mnm/", import.meta.url)), files = filesIn(MNM);

test("every file is in a folder, one level deep, and its name is there once", () => {
  assert.deepEqual(files.filter((f) => f.split("/").length !== 2), []);
  const names = files.filter((f) => f.endsWith(".mjs")).map((f) => path.basename(f));
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
});

test("every folder says in a few lines what belongs in it", () => {
  for (const d of fs.readdirSync(MNM)) {
    const text = fs.readFileSync(path.join(MNM, d, "README.md"), "utf8");
    assert.ok(text.trim().split("\n").length <= 10, d);
    for (const [, f] of text.matchAll(/`([\w./-]+\.(?:mjs|ts))`/g)) assert.ok([path.join(MNM, d, f), path.join(MNM, f)].some((at) => fs.existsSync(at)), `${d}/README.md names ${f}`);
  }
});

test("nothing in swarm/mnm/ needs a file outside it: only that folder is installed next to the workflow", () => {
  for (const f of files.filter((f) => f.endsWith(".mjs"))) {
    for (const [, to] of fs.readFileSync(path.join(MNM, f), "utf8").matchAll(/^(?:import|export) [^"\n]*from "(\.[^"]+)"/gm)) {
      const at = path.resolve(MNM, path.dirname(f), to);
      assert.ok(at.startsWith(MNM) && fs.existsSync(at), `${f} imports ${to}`);
    }
  }
});
