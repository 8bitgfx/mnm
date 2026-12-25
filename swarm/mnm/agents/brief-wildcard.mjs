// The Wildcard: one bold alternative, and coming back with a new one.
import { TRY_IT, list } from "./brief-shared.mjs";
import { WILDCARD_PROMPT } from "./wildcard.mjs";

// ---- The Wildcard ----

/** Proposes one bold alternative to the Lead's draft, or passes when the safe pick is already the boldest sound move. `plan`: an answer, not something to build. */
export const wildcard = ({ goal, draft, plan = true, answers = [] }) => `${WILDCARD_PROMPT}

# ${plan ? "The question" : "What the team is about to build"}
${goal}

# What the user said about it
${list(answers)}

# The Lead's draft ${plan ? "answer" : "plan"}
${JSON.stringify(draft)}

${TRY_IT}

Return:
- idea: your bold alternative, or leave empty to pass when the safe answer is already the boldest sound choice.
- whyBetter: why it could be much better than the safe pick.
- disprove: the concrete fact or test result that would prove it wrong.
- cheapTest: the cheapest way to test that, exact enough for a helper to run it.
- shown: what already settles that test, or leave empty: then a helper runs it.
- worktree: the output of \`git rev-parse --show-toplevel\`.`;

/** The Wildcard is asked again, in the thread it has, because the team knows more now. `news` is what it learned, `use` what an idea would be used for. */
export const wildcardAgain = ({ news, use, ideas }) => `The team has learned something since you last spoke. Look for a new bold idea in it.

# What is known now
${news}

# Your ideas so far, which don't count again
${list(ideas)}

# What a new one is for
${use}

What does this rule out, and what does it open up? What surprised everybody? A new idea takes another way, not an earlier one in other words. It must be sound and possible with what is really here. A helper runs your \`cheapTest\`, and code drops the idea when it doesn't hold, so make that test exact. Nothing new that holds? Pass with an empty \`idea\`. Return the same fields as before.`;
