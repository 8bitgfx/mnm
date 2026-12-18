// Hidden tests for P31: swarm/panel.html matches the exact output of building swarm/panel/src.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PANEL_DIR, ROOT } from "./_helper.mjs";

// Contract: "P31: swarm/panel.html is the result of building the committed panel source."
test("P31 swarm/panel.html matches a fresh in-memory build of swarm/panel/src", { timeout: 60000 }, async () => {
  const viteUrl = pathToFileURL(path.join(PANEL_DIR, "node_modules", "vite", "dist", "node", "index.js")).href;
  const { build } = await import(viteUrl);

  const { output } = await build({
    root: PANEL_DIR,
    configFile: false,
    logLevel: "silent",
    build: { write: false, cssCodeSplit: false, rollupOptions: { input: path.join(PANEL_DIR, "src", "main.tsx") } },
  });
  const js = output.filter((f) => f.type === "chunk").map((f) => f.code).join("\n").replace(/<\/script/gi, "<\\/script");
  const css = output.filter((f) => f.fileName.endsWith(".css")).map((f) => f.source).join("\n");
  const icon = fs.readFileSync(path.join(ROOT, "brand", "favicon.svg"), "utf8").trim();
  const rebuilt = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MnM Swarm</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
</html>
`;

  const committed = fs.readFileSync(path.join(ROOT, "swarm", "panel.html"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(committed, rebuilt.replace(/\r\n/g, "\n"), "swarm/panel.html is out of date with swarm/panel/src");
});
