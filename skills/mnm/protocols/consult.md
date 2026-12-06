# Consult: plan before any work

For questions such as "how should I prove X?", "how would I make this service faster?", "how should I fine-tune Y?" or "how do I test whether Z causes W?". No ledger and no chat panel. Config step 0 in SKILL.md still applies, because the reviewers need models.

1. **Pin the problem down.** Write what is asked, who uses the answer, what "right" or "good" means, and the constraints (data, compute, money, time, tools). Ask the user only what you can't infer, in one message.
2. **Frame it more than one way** for anything non-trivial (SKILL.md, how to work, step 2).
3. **Draft a plan.** Approach, how the answer will be checked, the cheapest decisive first step. Mark each claim as known or assumed.
4. **Wake the Scout and the Socratic Questioner in parallel,** each with its role file, the domain pack, the plan and the constraints (plus `memory.py packet` if `.mnm` exists).
   - Scout: what is already known or built, the current best result, and what can be reused as is.
   - Socratic Questioner: what the plan assumes, how success would be judged, and what would show it is wrong.
5. **Revise** while the questions still change the plan. Answer what you can from the Scout's findings; put the questions only the user can answer to them.
6. **Deliver the plan:**
   - **Ruler:** how the answer will be checked (a proof checker, a benchmark with equivalence, a metric with its validation, a pre-registered analysis), and why it can be trusted.
   - **Prior work:** what to reuse instead of rebuilding.
   - **Cheapest decisive step:** a derivation, a counterexample search, a baseline or a small run that could prove the plan wrong, with its budget.
   - **Stop rule:** the result that would end or redirect the work.
7. **Hand off.** If the user goes ahead, switch to Investigate. Seed memory with the plan's assumptions (`--kind assumption`), hypotheses and unchosen framings (`--kind hypothesis`), open questions (`--kind question`), contradictions (`--kind disagreement`) and the Scout's sources (`--kind source`).
