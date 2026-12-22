import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkExtras, ensureFastsh, ensureWorkmaxxing, parseSha256Sums, registerFastshMcp, verifySha256 } from "../mnm/extras.mjs";
import { WORKMAXXING } from "../mnm/workmaxxing.mjs";

test("WORKMAXXING contains the concise direct-engineering rules without bloating context", () => {
  assert.match(WORKMAXXING, /Start with the answer/);
  assert.match(WORKMAXXING, /Never weaken security or leak secrets/);
  assert.ok(WORKMAXXING.length < 600, `expected compact prompt, got ${WORKMAXXING.length} chars`);
});

test("parseSha256Sums and verifySha256 validate release checksums strictly", () => {
  const buf = Buffer.from("hello fastsh");
  const digest = crypto.createHash("sha256").update(buf).digest("hex");
  const sums = parseSha256Sums(`${digest}  fastsh-windows-x86_64.exe\n${"0".repeat(64)} *other.exe\n`);
  assert.equal(sums["fastsh-windows-x86_64.exe"], digest);
  assert.equal(verifySha256(buf, digest), true);
  assert.equal(verifySha256(Buffer.from("tampered"), digest), false);
  assert.equal(verifySha256(buf, "not-a-hash"), false);
});

test("ensureFastsh skips non-Windows cleanly, rejects bad checksums, and installs verified binaries", async () => {
  const linux = await ensureFastsh({ platform: "linux", arch: "x64" });
  assert.equal(linux.skipped, true);
  assert.equal(linux.ok, true);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-extras-"));
  const dest = path.join(tmp, "fastsh.exe");
  const payload = Buffer.from("MZ-fake-fastsh");
  const goodDigest = crypto.createHash("sha256").update(payload).digest("hex");
  try {
    const bad = await ensureFastsh({
      platform: "win32",
      arch: "x64",
      dest,
      env: { PATH: "", MNM_SKIP_MCP_REGISTER: "1" },
      fetchImpl: async () => ({
        ok: true,
        text: async () => `${"a".repeat(64)}  fastsh-windows-x86_64.exe\n`,
        arrayBuffer: async () => payload,
      }),
    });
    assert.equal(bad.ok, false);
    assert.equal(fs.existsSync(dest), false, "bad checksum must not leave binary behind");

    const ok = await ensureFastsh({
      platform: "win32",
      arch: "x64",
      dest,
      env: { PATH: "", MNM_SKIP_MCP_REGISTER: "1" },
      exec: () => ({ status: 0, stdout: "fastsh 2.0.0" }),
      fetchImpl: async () => ({
        ok: true,
        text: async () => `${goodDigest}  fastsh-windows-x86_64.exe\n`,
        arrayBuffer: async () => payload,
      }),
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.installed, true);
    assert.equal(fs.existsSync(dest), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("ensureWorkmaxxing reports missing Python/uv gracefully without throwing", async () => {
  const res = await ensureWorkmaxxing({ env: { PATH: "" }, exec: () => ({ status: 1 }) });
  assert.equal(res.ok, false);
  assert.match(res.note, /pip install git\+https:\/\/github\.com\/8bitgfx\/Workmaxxing\.git/);

  const state = checkExtras({ env: { PATH: "" }, platform: "linux" });
  assert.equal(state.workmaxxing.ok, false);
  assert.equal(state.fastsh.supported, false);
});

test("registerFastshMcp registers OpenCode and Gemini configs cleanly and idempotently", () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-mcp-"));
  const ocFile = path.join(homeDir, ".config", "opencode", "opencode.json");
  const gmFile = path.join(homeDir, ".gemini", "settings.json");
  fs.mkdirSync(path.dirname(ocFile), { recursive: true });
  fs.mkdirSync(path.dirname(gmFile), { recursive: true });
  fs.writeFileSync(ocFile, JSON.stringify({ providers: {} }));
  fs.writeFileSync(gmFile, JSON.stringify({ mcpServers: { existing: { command: "x" } } }));
  try {
    const first = registerFastshMcp("C:\\fastsh.exe", { userHome: homeDir, env: { PATH: "" } });
    assert.deepEqual(first.sort(), ["gemini", "opencode"]);
    const oc = JSON.parse(fs.readFileSync(ocFile, "utf8"));
    const gm = JSON.parse(fs.readFileSync(gmFile, "utf8"));
    assert.deepEqual(oc.mcp.fastsh, { type: "local", command: ["C:\\fastsh.exe", "mcp"], enabled: true });
    assert.deepEqual(gm.mcpServers.fastsh, { command: "C:\\fastsh.exe", args: ["mcp"] });
    assert.deepEqual(gm.mcpServers.existing, { command: "x" });
    assert.deepEqual(registerFastshMcp("C:\\fastsh.exe", { userHome: homeDir, env: { PATH: "" } }), []);
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});
