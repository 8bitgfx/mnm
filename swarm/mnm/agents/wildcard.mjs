// The Wildcard's prompt, and its bold idea as a point the Lead has to rule on.
import fs from "node:fs";
import { alike } from "../improve/improve.mjs";

export const WILDCARD_PROMPT = fs.readFileSync(new URL("./wildcard.md", import.meta.url), "utf8").replace(/\r/g, "").trim();

const said = (x) => typeof x === "string" && x.trim().length > 0;
/** Without an idea the Wildcard passed. */
export const hasIdea = (value) => Boolean(value && said(value.idea));

/** One that comes back later has to be new, and there has to be something that shows it can work, or a test that could. */
export const isFresh = (value, earlier) => hasIdea(value) && (said(value.shown) || said(value.cheapTest)) && !earlier.some((x) => alike(x, value.idea));

/** A helper's test showed that it doesn't work, and the test was big enough to say so. */
export const fellThrough = (tried) => tried?.result === "against" && tried.weight !== "thin";
const RESULT = { for: "it holds", less: "it holds, but falls short of what was hoped", against: "it doesn't hold", unclear: "nothing was settled" };

/** The bold idea as a point in the debate, for the Lead to rule on. `tried`: what a helper's test of it showed. */
export function formatPoint(value, tried) {
  const parts = [["", value?.idea], ["Why it could be much better: ", value?.whyBetter], ["What would prove it wrong: ", value?.disprove], ["The cheapest test: ", value?.cheapTest], ["What shows that it can work: ", value?.shown],
    ["A helper tested it: ", tried && `${RESULT[tried.result]}${tried.weight === "thin" ? " in a test too small to be sure" : ""}. ${tried.found || "The test did not finish in time. Its result is passed on if it still comes."}`]];
  return { from: "Wildcard", stance: "refine", about: "a bold alternative", text: parts.filter(([, x]) => said(x)).map(([label, x]) => label + x.trim()).join("\n") };
}
