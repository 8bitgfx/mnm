// Bundles panel.test.ts (it imports TSX) and runs it. Run: npm test
import { build } from "vite";
const { output } = await build({
  root: import.meta.dirname, configFile: false, logLevel: "warn",
  build: { ssr: "panel.test.ts", write: false }, ssr: { noExternal: true },
});
await import(`data:text/javascript,${encodeURIComponent(output[0].code)}`);
