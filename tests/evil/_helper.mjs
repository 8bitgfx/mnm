// Shared helpers for tests/evil: zero-dep panel TS loader, headless browser harness, and key dispatch.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const PANEL_DIR = path.join(ROOT, "swarm", "panel");

const moduleCache = new Map();

/** Loads a TypeScript file from swarm/panel directly via Node, falling back to Vite SSR if needed. */
export async function loadPanelModule(entry) {
  if (moduleCache.has(entry)) return moduleCache.get(entry);
  const full = path.join(PANEL_DIR, entry);
  try {
    const mod = await import(pathToFileURL(full).href);
    moduleCache.set(entry, mod);
    return mod;
  } catch {
    const viteUrl = pathToFileURL(path.join(PANEL_DIR, "node_modules", "vite", "dist", "node", "index.js")).href;
    const { build } = await import(viteUrl);
    const { output } = await build({
      root: PANEL_DIR,
      configFile: false,
      logLevel: "silent",
      build: { ssr: entry, write: false },
      ssr: { noExternal: true },
    });
    const mod = await import(`data:text/javascript,${encodeURIComponent(output[0].code)}`);
    moduleCache.set(entry, mod);
    return mod;
  }
}

/** Creates a minimal temporary git repository (zero external dependencies). */
export function makeGitRepo() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-repo-")));
  fs.writeFileSync(path.join(dir, "README.md"), "test\n");
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["config", "core.autocrlf", "false"],
    ["add", "-A"],
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"],
  ]) {
    execFileSync("git", args, { cwd: dir });
  }
  return dir;
}

const KEY_CODES = {
  Tab: 9,
  Enter: 13,
  Escape: 27,
  " ": 32,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
};

/** Sends a real key press with full arrow/navigation key codes. */
export async function pressKey(page, key) {
  const code = key === " " ? "Space" : key;
  const windowsVirtualKeyCode = KEY_CODES[key];
  for (const type of ["keyDown", "keyUp"]) {
    await page.send("Input.dispatchKeyEvent", {
      type,
      key,
      code,
      ...(windowsVirtualKeyCode ? { windowsVirtualKeyCode } : {}),
      ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}),
    });
  }
  await page.wait(40);
}

const DEFAULT_PROVIDERS = {
  claude: { name: "Claude", models: ["claude-opus-5-5", "claude-sonnet-5-5"] },
  google: { name: "Google", models: ["gemini-4-neon"] },
  open: { name: "Open", models: ["deepseek-flash-free"] },
};

/** Opens the real MnM panel in headless Chrome/Edge with isolated MNM_HOME, caches, and server (zero npm deps). */
export async function withLivePanel(t, opts, play) {
  const { browser, open } = await import("../../swarm/test/browser.mjs");
  if (!browser()) {
    t.skip("no Edge or Chrome here");
    return;
  }

  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-panel-")));
  const mnmHome = path.join(tmp, "home");
  const t3Home = path.join(tmp, "t3");
  const caches = path.join(tmp, "caches");
  fs.mkdirSync(mnmHome, { recursive: true });
  fs.mkdirSync(path.join(t3Home, "userdata"), { recursive: true });
  fs.mkdirSync(caches, { recursive: true });
  fs.writeFileSync(path.join(t3Home, "userdata", "settings.json"), JSON.stringify({ workflowsEnabled: true }));

  const configPath = path.join(mnmHome, "swarm.json");
  if (opts.swarmJson !== undefined) {
    fs.writeFileSync(configPath, JSON.stringify(opts.swarmJson));
  }

  const providers = opts.providers ?? DEFAULT_PROVIDERS;
  for (const [id, data] of Object.entries(providers)) {
    fs.writeFileSync(
      path.join(caches, `${id}.json`),
      JSON.stringify({
        enabled: true,
        status: "ready",
        instanceId: id,
        ...data,
        models: (data.models ?? []).map((slug) =>
          typeof slug === "string"
            ? {
                slug,
                capabilities: {
                  optionDescriptors: [
                    { id: "effort", type: "select", options: ["low", "medium", "high", "max"].map((o) => ({ id: o })) },
                  ],
                },
              }
            : slug,
        ),
      }),
    );
  }

  const engine = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8").on("data", (c) => (body += c)).on("end", () => {
      const args = JSON.parse(body);
      if (args[0] === "workflow" && args[1] === "list") {
        res.end(JSON.stringify({ code: 0, out: "[]" }));
        return;
      }
      res.end(JSON.stringify({ code: 0, out: "{}" }));
    });
  });
  await new Promise((ok) => engine.listen(0, "127.0.0.1", ok));

  const envKeys = ["MNM_HOME", "T3CODE_HOME", "MNM_T3_CACHES", "MNM_T3", "MNM_TEST_T3", "MNM_CONFIG", "MNM_VAULT_BACKEND"];
  const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
  process.env.MNM_HOME = mnmHome;
  process.env.T3CODE_HOME = t3Home;
  process.env.MNM_T3_CACHES = caches;
  process.env.MNM_T3 = path.join(ROOT, "swarm", "test", "fake-cli.mjs");
  process.env.MNM_TEST_T3 = String(engine.address().port);
  process.env.MNM_CONFIG = path.join(mnmHome, "config.json");
  process.env.MNM_VAULT_BACKEND = "file";

  const { startServer } = await import("../../swarm/server.mjs");
  const server = await startServer(0, { pollMs: 50, waits: [50, 200] });
  const url = `http://127.0.0.1:${server.address().port}`;
  const dir = makeGitRepo();

  t.after(async () => {
    server.close();
    server.closeAllConnections();
    engine.closeAllConnections();
    await new Promise((ok) => engine.close(ok));
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });

  const page = await open(`${url}/?project=${encodeURIComponent(dir)}`, {
    width: opts.width ?? 490,
    height: opts.height ?? 860,
  });
  t.after(() => page.close());

  for (let i = 0; i < 40; i++) {
    if (await page.seen("Skip")) {
      await page.click("Skip");
      break;
    }
    if (await page.has("Settings")) break;
    await page.wait(75);
  }

  if (opts.openSettings !== false) {
    await page.click("Settings");
    await page.until("Settings loaded", () => page.js(`!!document.querySelector('[role="radiogroup"]')`));
  }

  await play({ url, page, dir, configPath });
  assert.deepEqual(page.errors, []);
}

/** Extracts the effort option value from a fake-t3 seen entry. */
export const effortOf = (entry) => entry?.model?.options?.find((o) => o.id === "effort")?.value ?? null;
