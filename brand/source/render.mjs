// Draws every brand picture again: `node brand/source/render.mjs`, or only some: `node brand/source/render.mjs social mods`.
import { fileURLToPath } from "node:url";
import { shoot } from "./shoot.mjs";

const root = new URL("../../", import.meta.url), PICTURES = {
  social: ["docs/readme/social.jpg", 1280, 640], mods: ["docs/readme/social-mods.jpg", 1280, 640],
  "banner-dark": ["docs/readme/banner-dark.webp", 1640, 480], "banner-light": ["docs/readme/banner-light.webp", 1640, 480],
  board: ["brand/brand-board.webp", 2400, 1800],
  struck: ["brand/art/struck.webp", 1200, 1200], "struck-light": ["brand/art/struck-light.webp", 1200, 1200], die: ["brand/art/die.webp", 1200, 1200], scores: ["brand/art/scores.webp", 1200, 1200],
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PICTURES);
await shoot(names.map((name) => {
  if (!PICTURES[name]) throw new Error(`No picture "${name}". There are: ${Object.keys(PICTURES).join(", ")}`);
  const [file, width, height] = PICTURES[name];
  return { url: `${new URL("scene.html", import.meta.url)}#${name}`, file: fileURLToPath(new URL(file, root)), width, height };
}));
