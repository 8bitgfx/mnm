// A pretend network for the tests, a home of their own, and small projects to look things up for.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-web-")), real = globalThis.fetch;
process.env.MNM_HOME = path.join(dir, "home");
// The settings of whoever runs the tests must not decide how they end.
process.env.npm_config_userconfig = path.join(dir, "no-npmrc");
for (const k of Object.keys(process.env)) if (/^(npm_config_registry|VIRTUAL_ENV|PIP_|UV_)/i.test(k)) delete process.env[k];
after(() => { globalThis.fetch = real; fs.rmSync(dir, { recursive: true, force: true }); });

/** Every address asked for in this test. */
export const calls = [];
let n = 0;
beforeEach(() => { calls.length = 0; globalThis.fetch = async (u) => { throw new Error(`unexpected request ${u}`); }; });
/** Answers by a piece of the address: a status, text, or something to send as JSON. No answer means no network. */
export const web = (routes) => { globalThis.fetch = async (url, o) => {
  calls.push(String(url));
  assert.ok(o.signal, "every request can time out");
  assert.equal(o.headers["user-agent"], "mnm");
  const hit = Object.entries(routes).find(([k]) => String(url).includes(k))?.[1];
  if (hit === undefined) throw new TypeError("fetch failed");
  return typeof hit === "number" ? new Response("", { status: hit, headers: { "retry-after": "999" } }) : new Response(typeof hit === "string" ? hit : JSON.stringify(hit));
}; };
export const project = (files) => {
  const at = path.join(dir, `p${n++}`);
  fs.mkdirSync(path.join(at, ".git"), { recursive: true });
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); fs.writeFileSync(path.join(at, f), typeof t === "string" ? t : JSON.stringify(t)); }
  return at;
};
