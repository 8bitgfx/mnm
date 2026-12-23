// The Wildcard's prompt, and its bold idea as a point the Lead has to rule on.
import fs from "node:fs";
import { alike } from "../improve/improve.mjs";

export const WILDCARD_PROMPT = fs.readFileSync(new URL("./wildcard.md", import.meta.url), "utf8").replace(/\r/g, "").trim();

const said = (x) => typeof x === "string" && x.trim().length > 0;
/** Without an idea the Wildcard passed. */
export const hasIdea = (value) => Boolean(value && said(value.idea));

/** One that comes back later has to be new, and something has to show that it can work: a guess would only keep the team busy. */
export const isFresh = (value, earlier) => hasIdea(value) && said(value.shown) && !earlier.some((x) => alike(x, value.idea));

/** The bold idea as a point in the debate, for the Lead to rule on. */
export function formatPoint(value) {
  const parts = [["", value?.idea], ["Why it could be much better: ", value?.whyBetter], ["What would prove it wrong: ", value?.disprove], ["The cheapest test: ", value?.cheapTest], ["What shows that it can work: ", value?.shown]];
  return { from: "Wildcard", stance: "refine", about: "a bold alternative", text: parts.filter(([, x]) => said(x)).map(([label, x]) => label + x.trim()).join("\n") };
}
