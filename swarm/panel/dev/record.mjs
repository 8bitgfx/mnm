// Films the README's pictures in docs/readme: node swarm/panel/dev/record.mjs [question|mod|key|broken|talk|report|hero] [dark|light]. Each is an animated WebP that shows one small thing of the real panel, with the made-up job of story.mjs. Needs ffmpeg and Edge or Chrome.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { quit } from "../../test/browser.mjs";
import { screen, SLOW, stage, wait } from "./stage.mjs";
import { beats, checks, upTo } from "./story.mjs";

const OUT = fileURLToPath(new URL("../../../docs/readme/", import.meta.url)), FPS = 20;

/** Films while `act` goes on and makes an animated WebP of it. It fades out at its end and its beginning fades in, so it goes round without a jump. */
async function film(page, file, act) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-film-")), step = (1000 / FPS) * SLOW, melt = 5;
  let began = performance.now(), on = true, many = 0, late = 0;
  const camera = (async () => {
    for (; on; many++) {
      if (page.still) { const from = performance.now(); while (page.still) await new Promise((ok) => setTimeout(ok, 5)); began += performance.now() - from; }
      const early = began + many * step - performance.now();
      if (early > 0) await new Promise((ok) => setTimeout(ok, early)); else if (early < -step) late++;
      const { data } = await page.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true });
      fs.writeFileSync(path.join(dir, `${String(many).padStart(4, "0")}.png`), Buffer.from(data, "base64"));
    }
  })();
  await act();
  await page.veil(1);
  await wait((melt + 1) / FPS);
  on = false;
  await camera;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(FPS), "-i", path.join(dir, "%04d.png"), "-filter_complex",
    `[0:v]split[a][b];[a]trim=end_frame=1,loop=${melt}:1:0,setpts=N/${FPS}/TB,format=yuva444p,fade=in:0:${melt}:alpha=1,setpts=PTS+${(many - melt) / FPS}/TB[first];[b][first]overlay=eof_action=pass:format=gbrp,format=rgb24,split[x][y];[x]palettegen=max_colors=256:stats_mode=full[p];[y][p]paletteuse=dither=none:diff_mode=rectangle`, "-c:v", "libwebp_anim", "-lossless", "1", "-compression_level", "6", "-loop", "0", file]);
  console.log(`${path.basename(file)}: ${(many / FPS).toFixed(1)} s, ${Math.round(fs.statSync(file).size / 1000)} KB${late ? `, ${late} frames late` : ""}`);
  fs.rmSync(dir, { recursive: true, force: true });
}

const RING = ".m-nav, .m-main > :not(.m-board) { display: none !important } .m-main { padding: 0 !important; overflow: hidden !important } .m-board { height: 100vh; margin: 0 !important; padding: 0 !important; display: grid; align-items: center } .m-stage { width: 315px; max-width: none !important }";
/** The small things. Each says what stands there at first, how it is framed, and what happens. */
const SHOWS = {
  /** A question, a tap, and the work goes on. */
  question: { from: [...beats.start, ...beats.ask], width: 440, height: 330, css: ".m-nav, .m-working, .m-doors, .m-inuse, .m-group { display: none !important } .m-main { padding-top: 14px !important; overflow: hidden !important } .m-main .m-stage { max-width: 315px !important }", async act(page, s) {
    await wait(1.6);
    await page.tap("Every category", undefined, () => s.play([...beats.council, ...beats.plan, ...beats.build.slice(0, 3)]));
    await wait(0.4);
    await s.play(beats.build.slice(3, 10), 2.4);
    await wait(1.2);
  } },
  /** An agent asks for a mod; it goes in and is in use. */
  mod: { from: upTo("build").slice(0, -8), env: { MODASK: "1" }, width: 400, height: 300, css: ".m-nav, .m-board, .m-working, .m-doors, .m-news-of { display: none !important } .m-main { padding-top: 172px !important; overflow: visible !important } .m-page { height: 420px } .m-panel { overflow: visible } .m-corner { top: 16px !important; right: 16px !important; width: 368px !important }", async act(page) {
    await wait(1.6);
    await page.tap("Install", undefined, () => page.camera("translateY(-94px)", 0.1));
    await wait(2.4);
  } },
  /** An agent asks for a key; it is typed in and kept. */
  key: { from: upTo("build").slice(0, -8), env: { ASKS: "1" }, width: 400, height: 300, css: ".m-corner { top: 16px !important; right: 16px !important; width: 368px !important } .m-sheet > div { height: 100% !important; max-height: none !important; border-radius: 0 !important } .m-sheet :is(.m-asking, .m-keynote, .m-group, .m-keyform, .m-note, header) { display: none !important } .m-sheet .m-inner { padding-top: 64px !important }", before: (page) => page.js(`(async () => { const tap = (say) => [...document.querySelectorAll("button")].find((b) => (b.ariaLabel ?? b.innerText).startsWith(say)).click(); tap("More"); await new Promise((ok) => setTimeout(ok, 200)); tap("Keys"); })()`).then(() => wait(0.6)), async act(page) {
    await wait(1.1);
    await page.tap("HF_TOKEN", ".m-corner input");
    await page.words("hf_example_not_a_real_key", 0.9, /../g);
    await wait(0.15);
    await page.tap("Save", ".m-corner button", () => {});
    await wait(2.2);
  } },
  /** A hidden test fails, an AI repairs it, and it holds. */
  broken: { from: [...upTo("test"), checks("ok", "ok", "now")], css: ".m-nav, .m-board, .m-doors, .m-inuse, .m-group { display: none !important } .m-main { padding-top: 34px !important; overflow: hidden !important }", async act(page, s) {
    await wait(0.8);
    await s.play([checks("ok", "ok", "bad")]);
    await wait(0.6);
    await s.play(beats.repair);
    await wait(1.4);
    await s.play(beats.repaired); await s.play([checks("ok", "ok", "now")]);
    await wait(0.9);
    await s.play([checks("ok", "ok", "ok")]);
    await wait(1.3);
  } },
  /** A tap on an AI, a message, and its answer. */
  talk: { from: upTo("end"), width: 440, height: 330, css: `${RING} .m-sheet :is(.m-list, .m-words, .m-person, .m-note), .m-sheet .m-box + .m-row { display: none !important } .m-sheet > div { height: 296px }`, async act(page) {
    await wait(0.9);
    await page.tap("Checker");
    await wait(0.35);
    await page.tap("Message Checker", "textarea");
    await page.words("How many test images leaked?", 0.8);
    await page.tap("Send");
    await wait(3.6);
  } },
  /** The report: numbers, and why they changed. */
  report: { from: upTo("end"), width: 440, height: 330, css: ".m-sheet > div { height: 100% !important; max-height: none !important; border-radius: 0 !important } .m-sheet > div > :is(header, footer) { display: none !important } .m-sheet .m-inner { padding-top: 22px !important }", before: (page) => page.js(`[...document.querySelectorAll("button")].find((b) => b.innerText === "Report").click()`).then(() => wait(0.7)), async act(page) {
    await wait(1.4);
    await page.scroll(9999, 1.8);
    await wait(2.6);
  } },
  /** All of it in one go, with the job's name on top: the question, the work, the end. */
  hero: { from: [...beats.start, ...beats.ask], width: 402, height: 438, veil: 84, css: ".m-main:has(.m-ask) .m-board { visibility: hidden } .m-working, .m-doors, .m-inuse, .m-group, .m-checks, .m-news-of > div > :not(.m-ask) { display: none !important } .m-main { overflow: hidden !important } .m-main .m-stage { max-width: 340px !important }", async act(page, s) {
    await wait(1.5);
    await page.tap("Every category", undefined, () => s.play([...beats.council, ...beats.plan, ...beats.build.slice(0, 5)]));
    await wait(0.3);
    await s.play(beats.build.slice(5), 4.2); await s.play([...beats.test, ...beats.passes, ...beats.review]);
    await wait(0.7);
    await s.play(beats.end);
    await wait(3.2);
  } },
};

const asked = process.argv.slice(2), pick = (all) => { const some = all.filter((x) => asked.includes(x)); return some.length ? some : all; };
for (const theme of pick(["dark", "light"])) for (const name of pick(Object.keys(SHOWS))) {
  const { from, env, before, act, ...frame } = SHOWS[name], s = await stage(from, env), page = await screen(s.url, theme, frame.width ? { ...frame, scale: name === "hero" ? 2 : 800 / frame.width } : frame);
  await before?.(page);
  await wait(0.3);
  await film(page, path.join(OUT, `${name}-${theme}.webp`), () => act(page, s));
  s.close();
  await page.close();
}
await quit();
process.exit(0);
