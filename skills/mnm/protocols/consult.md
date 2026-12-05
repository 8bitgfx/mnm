# Consult: plan before any run

For questions such as "how should I fine-tune X?" or "how would I build a model that does Y?". There is no ledger and no chat panel. Config step 0 in SKILL.md still applies, because the reviewers need models.

1. **Pin the problem down.** Write it as: input → output, who uses the output, what "good" means, and the constraints (data on hand, compute, money, latency). Ask the user only what you can't infer, in one message.
2. **Draft a plan.** Keep it short: approach, data, how quality will be measured, baseline, first experiment. Mark each claim as known or assumed.
3. **Wake the Scout and the Questioner in parallel.** Give each its role file plus the plan and constraints. If `.mnm` already exists, add `memory.py packet` as well.
   - Scout: the closest existing systems, datasets, base models and evaluation methods, the current best result, and what can be reused as is.
   - Questioner: what the plan assumes, how its success would be measured, and what would show it is wrong.
4. **Revise once.** Answer what you can from the Scout's findings. Put the questions only the user can answer to them. Allow at most one more round.
5. **Deliver the plan:**
   - **Ruler:** the metric, and how you will know it is trustworthy. If outputs are judged by a model or by people, follow [metric-first.md](./metric-first.md).
   - **Data:** sources, how training pairs are made, how splits stay leak-free (`audit.py near-dup`, `groups`).
   - **Cheapest baseline:** prompting, retrieval or few-shot with a strong model before any fine-tune. Fine-tune only to fix errors the baseline measurably makes.
   - **First experiment:** the cheapest run that could prove the plan wrong, with its budget.
   - **Stop rule:** the result that would end or redirect the project.
6. **Hand off.** If the user goes ahead, start Experiment mode. Seed memory with the plan's assumptions (`--kind assumption`), hypotheses (`--kind hypothesis`), the Questioner's unresolved contradictions (`--kind disagreement`) and the Scout's sources (`--kind source`), so nothing gets researched twice.
