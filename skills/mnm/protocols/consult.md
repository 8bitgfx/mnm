# Consult: plan before any work

For questions such as "how should I prove X?", "how would I make this service faster?", "how should I fine-tune Y?" or "how do I test whether Z causes W?". No ledger needed. Call `mnm_start` first: the reviewers need the user's models.

1. **Grill first: pin the problem down.** Write what is asked, who uses the answer, what "right" or "good" means, and the constraints (data, compute, money, time, tools). Read the packet's USER RULES and USER DECISIONS first and never re-ask them. Then ask what you can't infer as **2 to 4 quick questions**, each about a decision that changes the work (scope, target, budget, what counts as done, when to stop and ask). Pick the `mnm_ask` kind that is easiest to answer: `choice` for one direction out of several, `multi` when several can apply ("which of these should it include?"), `confirm` for a yes/no, `text` only when no options fit. Give 2 to 5 short, concrete options, each with a few words on what it means; put your recommendation first and mark it "(recommended)". The user's own answer is always allowed. Without the panel, ask them in one message. Save each answer with `memory.py add --kind decision --who user --from <the id mnm_ask returned> --text "<question>: <answer>"`. Skip the grill only when the request is already fully specified, and say so in one line.
2. **Frame it more than one way** for anything non-trivial (SKILL.md, how to work, step 2).
3. **Draft a plan.** Approach, how the answer will be checked, the cheapest decisive first step. Mark each claim as known or assumed.
4. **Run `mnm_council` stage `consult`** with the plan and the constraints as the subject. It briefs the roles itself.
   - Scout: what is already known or built, the current best result, and what can be reused as is.
   - Socratic Questioner: what the plan assumes, how success would be judged, and what would show it is wrong.
   - Referee: whether the plan answers the user's goal and is worth doing.
5. **Revise** while the questions still change the plan. Answer what you can from the Scout's findings; put the questions only the user can answer to them.
6. **Deliver the plan:**
   - **Ruler:** how the answer will be checked (a proof checker, a benchmark with equivalence, a metric with its validation, a pre-registered analysis), and why it can be trusted.
   - **Prior work:** what to reuse instead of rebuilding.
   - **Cheapest decisive step:** a derivation, a counterexample search, a baseline or a small run that could prove the plan wrong, with its budget.
   - **Stop rule:** the result that would end or redirect the work.
7. **Hand off.** If the user goes ahead, switch to Investigate. Seed memory with the plan's assumptions (`--kind assumption`), hypotheses and unchosen framings (`--kind hypothesis`), open questions (`--kind question`), contradictions (`--kind disagreement`) and the Scout's sources (`--kind source`).
