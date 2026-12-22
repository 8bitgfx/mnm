// The Wildcard's prompt, and its bold idea as a point the Lead has to rule on.
import fs from "node:fs";

export const WILDCARD_PROMPT = fs.readFileSync(new URL("./wildcard.md", import.meta.url), "utf8").replace(/\r/g, "").trim();

const said = (x) => typeof x === "string" && x.trim().length > 0;
/** Without an idea the Wildcard passed. */
export const hasIdea = (value) => Boolean(value && said(value.idea));

/** The bold idea as a point in the debate, for the Lead to rule on. */
export function formatPoint(value) {
  const parts = [["", value?.idea], ["Why it could be much better: ", value?.whyBetter], ["What would prove it wrong: ", value?.disprove], ["The cheapest test: ", value?.cheapTest]];
  return { from: "Wildcard", stance: "refine", about: "a bold alternative", text: parts.filter(([, x]) => said(x)).map(([label, x]) => label + x.trim()).join("\n") };
}
