// Builds the panel into one file, swarm/panel.html, which swarm/app/server.mjs serves. Run: npm run build
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const { output } = await build({
  root: here, configFile: false, logLevel: "warn",
  build: { write: false, cssCodeSplit: false, rollupOptions: { input: `${here}src/main.tsx` } },
});
const js = output.filter((f) => f.type === "chunk").map((f) => f.code).join("\n").replace(/<\/script/gi, "<\\/script");
const css = output.filter((f) => f.fileName.endsWith(".css")).map((f) => f.source).join("\n");
const icon = fs.readFileSync(`${here}../../brand/favicon.svg`, "utf8").trim();
fs.writeFileSync(`${here}../panel.html`, `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MnM Swarm</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
</html>
`);
