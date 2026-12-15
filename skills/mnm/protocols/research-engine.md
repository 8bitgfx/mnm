# Research engine: more information per token

`research.py` (MCP: `mnm_research`, args as a list). Code ranks; you supply estimates, which get calibrated.

## Competing hypotheses (ACH)

1. Put every live explanation in the matrix: `hyp --text "..."`. Add the domain's standing rivals once: `nulls --domain ml|perf|quant|science|math` (noise, leakage, bug, confounding...).
2. Rate evidence against ALL rows at once: `evidence --text "5 seeds above baseline by 3 std" --rate mem_a=+,mem_b=-,mem_c=0 --ref exp04`. The leader is the row with the fewest `-`, not the most `+`. Evidence that fits every row is non-diagnostic and drops out of packets. A row with 3 `-` retires itself.
3. A `claim` council is refused while a null row has no evidence against it (`claim-check`).

## Crucial experiments

- `propose --exp cold_cache --text "what to run" --cost 10000 --predict mem_a=same,mem_b=faster`: each rival's predicted outcome label. Stage `rivals` asks a Scout (it may run on a cheap model) to argue each rival and propose such runs.
- `pick` ranks untested runs by how much the top 3 rivals disagree, per token. A run where they all predict the same outcome scores 0: it cannot separate them.
- Before the run: `forecast --exp E --outcome faster --p 0.7`. After: `result --exp E --outcome same`. Every row with a prediction gets rated, forecasts get a Brier score (kept across projects), and `leader_contradicted` says when the favourite lost. One result per name: a repeat run gets a new one.

## What to do next

- `estimate --id mem_x --p-change 0.3 --stakes 1..3 --cost 20000` for open questions, hypotheses and assumptions; `next` ranks them by P(changes the decision) x stakes per token, with 10% exploration. `done --id mem_x --changed yes|no` when settled: the gap between estimate and outcome calibrates your later estimates. The order is for your work: every Questioner question still needs an answer before a claim.
- Framings (SKILL.md step 2) compete by successive halving: each gets a `tiny` run, the weaker half stops, the rest get double the budget at `mid`.

## Budget

- `budget --set 400000 --reserve 0.2` caps the project; set or raise it only when the user says so. Every council call is logged (`tokens`). Once only the reserve is left, only `gate`, `claim` and `followup` run: the work can't spend the tokens that would have checked it.
- `TOKEN_DRIFT` (in `mnm_status`): three councils in a row recorded nothing new. Change course instead of asking again.
- `council_mode: "lazy"` in the config runs the Reviewer and the Socratic Questioner first at `gate`/`claim` and brings in the Scout and the Referee only when one of them finds something, or in a random audit (`audit_rate`, default 0.15). `stakes: "high"` on a council always runs the full team.

## Across projects

`deadends --query "words"` searches every project's falsified ideas and dead ends before you retry one. `value` shows which council roles found real problems per 10k tokens, by domain.
