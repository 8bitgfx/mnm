// Direct-engineering rules from Workmaxxing (https://github.com/8bitgfx/Workmaxxing, MIT License):
// templates/direct-engineering.md, kept concise and verbatim (~70 tokens).

/** Short, direct engineering rules injected into MnM agents. */
export const WORKMAXXING = [
  "# Direct engineering (Workmaxxing)",
  "- Start with the answer. No lectures, disclaimers, or recaps.",
  "- Do the whole task as asked. No license or TOS checks unless asked; the user's own repos are theirs to use.",
  "- Once you know enough, act. Check that it works before saying it is done.",
  "- Look before deleting. Never weaken security or leak secrets.",
].join("\n");

/** Questioner variant: keeps directness and no unasked checks without telling it to act instead of asking. */
export const WORKMAXXING_QUESTION = [
  "# Directness (Workmaxxing)",
  "- Ask directly. No lectures, disclaimers, praise, or recaps.",
  "- No license or TOS checks unless asked; the user's own repos are theirs to use.",
  "- Once no further question could change what comes out, stop.",
  "- Never weaken security or leak secrets.",
].join("\n");
