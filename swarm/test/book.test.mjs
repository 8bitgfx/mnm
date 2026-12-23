// One book for each repository, and one entry for each lesson in it.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { bookFile, forget, history, own, write } from "../mnm/memory/notes.mjs";
import { isOn, setSharing } from "../mnm/memory/share.mjs";
import { repo, tempDir, withHome } from "./helpers.mjs";

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const add = (from, name = "wt") => { const at = path.join(tempDir("mnm-wt-"), name); git(from, "worktree", "add", "-q", "--detach", at); return at; };
/** Where an older MnM kept the book of this folder. */
const oldBook = (dir) => {
  let real = path.resolve(dir); try { real = fs.realpathSync.native(real); } catch {}
  const at = real.replace(/\\/g, "/");
  return path.join(process.env.MNM_HOME, "projects", `${path.basename(at).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}-${crypto.createHash("sha256").update(at.toLowerCase()).digest("hex").slice(0, 8)}`);
};
const row = (text, day, more = {}) => ({ id: `n_${crypto.createHash("sha256").update(`gotcha|${text.toLowerCase()}`).digest("hex").slice(0, 10)}`, at: `2026-01-0${day}T00:00:00.000Z`, kind: "gotcha", text, files: [], by: "a builder", run: `r${day}`, proven: false, ...more });
const put = (dir, rows, more = {}) => {
  const at = oldBook(dir);
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, "notes.jsonl"), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
  for (const [f, text] of Object.entries(more)) fs.writeFileSync(path.join(at, f), text);
  return at;
};
const run = (project) => `${JSON.stringify({ type: "start", project })}\n`;
const texts = (dir) => own(dir).map((n) => n.text).sort();

test("every checkout of a repository has one book, and old ones are added once, whole, in the order of time", async () => {
  const main = repo({ "a.js": "1" }), wt = add(main), lost = add(main);
  await withHome({ "runs/lost.jsonl": run(lost) }, async () => {
    const a = row("The build wants NODE_ENV", 1), gone = row("Port 80 is taken", 2);
    const old = put(wt, [gone, row("Windows locks open files", 3)], { "reading.jsonl": `${JSON.stringify({ op: "opened", ids: ["n_1"] })}\n` }), theirs = put(lost, [row("Only the lost checkout knew", 4)]);
    put(main, [a, { op: "forget", id: gone.id, at: "2026-01-05T00:00:00.000Z" }]);
    git(main, "branch", "mnm/lost/main");
    fs.rmSync(lost, { recursive: true, force: true }); // only the branch of its run shows where it belonged
    assert.equal(bookFile(wt), bookFile(main)); assert.equal(path.dirname(bookFile(main)), oldBook(main));
    assert.deepEqual(texts(main), ["Only the lost checkout knew", "The build wants NODE_ENV", "Windows locks open files"], "what was taken back later stays away");
    assert.equal(history(main).length, 5); assert.ok(fs.existsSync(path.join(old, "notes.jsonl")) && fs.existsSync(theirs), "the old books stay");
    const before = fs.readFileSync(bookFile(main), "utf8");
    // An older MnM that still runs writes in the old place, and may be seen by another process.
    fs.appendFileSync(path.join(old, "notes.jsonl"), `${JSON.stringify(row("Written by an old run", 6))}\n`);
    const code = `import { own } from ${JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, "../mnm/memory/notes.mjs")).href)}; console.log(own(${JSON.stringify(wt)}).length);`;
    const said = await Promise.all([1, 2, 3].map(() => new Promise((ok) => { let out = ""; const p = spawn(process.execPath, ["--input-type=module", "-e", code], { env: process.env }); p.stdout.on("data", (b) => { out += b; }); p.on("close", () => ok(out.trim())); })));
    assert.deepEqual(said, ["4", "4", "4"]);
    assert.equal(fs.readFileSync(bookFile(main), "utf8"), `${before}${JSON.stringify(row("Written by an old run", 6))}\n`, "one line more, once");
  });
});

test("the book of a checkout that is gone is found by another name of its folder too", async () => {
  const main = repo({ "a.js": "1" }), lost = add(main), link = path.join(tempDir("mnm-link-"), "short");
  fs.symlinkSync(path.dirname(lost), link, "junction");
  await withHome({ "runs/lost.jsonl": run(path.join(link, path.basename(lost))) }, async () => {
    put(lost, [row("Only the lost checkout knew", 1)]);
    git(main, "branch", "mnm/lost/main");
    fs.rmSync(lost, { recursive: true, force: true });
    assert.deepEqual(texts(main), ["Only the lost checkout knew"]);
  });
});

test("clones are one project when the remote and the first commit are the same, a fork or another project never is", async () => {
  const first = repo({ "a.js": "1" }), clone = (url, from = first) => { const at = path.join(tempDir("mnm-cl-"), "shop"); git(from, "clone", "-q", from, at); git(at, "remote", "set-url", "origin", url); return at; };
  const a = clone("https://github.com/me/shop.git"), b = clone("git@github.com:me/shop"), fork = clone("https://github.com/you/shop.git"), other = clone("https://github.com/me/shop.git", repo({ "b.js": "2" })), local = clone(first);
  const all = [a, b, fork, other, local];
  await withHome(Object.fromEntries(all.map((d, i) => [`runs/r${i}.jsonl`, run(d)])), async () => {
    all.forEach((d, i) => put(d, [row(`Known in ${i}`, i + 1)]));
    assert.deepEqual(texts(a), ["Known in 0", "Known in 1"]);
    assert.equal(bookFile(b), bookFile(a));
    for (const [i, d] of [[2, fork], [3, other], [4, local]]) assert.deepEqual(texts(d), [`Known in ${i}`]);
  });
});

test("what was written where nothing may be shared is not shared out of the one book either", async () => {
  const main = repo({ "a.js": "1" }), wt = add(main);
  await withHome({}, async () => {
    put(wt, [row("Kept to myself", 1)], { "keep-notes-here": "" });
    write(main, { kind: "gotcha", text: "For everybody", by: "a builder", run: "r" });
    write(wt, { kind: "gotcha", text: "Also only here", by: "a builder", run: "r" });
    assert.deepEqual(own(main).filter((n) => n.here).map((n) => n.text).sort(), ["Also only here", "Kept to myself"]);
    assert.deepEqual([isOn(main), isOn(wt)], [true, false]);
    await setSharing(main, false);
    assert.equal(isOn(add(main, "third")), false, "off for the project is off in every checkout");
  });
});

test("the same lesson in other words is one entry with a count; other numbers, a 'not' or another job are not the same", async () => {
  const dir = repo({ "a.js": "1" });
  await withHome({}, async () => {
    const say = (kind, text, more = {}) => write(dir, { kind, text, by: "a builder", run: "r1", files: ["a.js"], ...more });
    const id = say("gotcha", "In highspy 1.15.1, mixing threads=1 and threads=2 across Highs instances in one process aborts with kNotset because of the global scheduler.");
    const twin = say("gotcha", "In highspy==1.15.1, setting threads=1 on one Highs() instance and threads=2 on a later Highs() instance in the same process fails with kNotset.");
    say("gotcha", "In highspy 1.15.1, calling multiprocessing fork after Highs.run() in the parent deadlocks the child scheduler.");
    let [n, ...rest] = own(dir).filter((x) => /threads/.test(x.text));
    assert.deepEqual([n.id, n.seen, n.also.map((x) => x.id), rest.length, own(dir).length], [id, 2, [twin], 0, 2]);
    say("finding", "The painter reached an average hidden area colour error of 5.0"); say("finding", "The painter reached an average hidden area colour error of 1.4");
    say("finding", "Caching the compiled texture atlas makes loading faster"); say("finding", "Caching the compiled texture atlas does not make loading faster");
    say("deadend", "Update the docs: broke \"answers reach the run under their names\""); say("deadend", "Redesign the stage: broke \"answers reach the run under their names\"");
    assert.equal(own(dir).length, 8);
    forget(dir, twin, "fixed"); // by either name
    assert.ok(!own(dir).some((x) => /threads/.test(x.text)));
  });
});
