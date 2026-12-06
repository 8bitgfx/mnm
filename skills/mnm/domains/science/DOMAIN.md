# Science pack

For empirical studies in any field: lab or field experiments, simulations, A/B tests, observational data, surveys.

## Method

1. **Write the plan before the data.** The hypothesis, the primary outcome, the analysis, the sample size and the stop rule, saved as `memory.py add --kind hypothesis` (and on OSF or AsPredicted if it will be published). Anything decided after seeing the data is exploratory and must be labelled so.
2. **Size it.** `checks.py power --effect <d>` before collecting. A null result from an underpowered study says almost nothing.
3. **Draw the causal story.** Sketch the causal graph (DAGitty) and name the confounders, colliders and mediators. Randomise and blind where you can; otherwise say which adjustment identifies the effect (DoWhy can check it).
4. **Calibrate the instrument.** As with a model judge, show the measurement tracks the quantity: reference standards, inter-rater agreement (`audit.py judge-agreement`), known-answer controls.
5. **Check units.** Use `pint` or dimensional analysis in code; a units mismatch should fail loudly.
6. **Report effect sizes with intervals**, not only p-values. Use statsmodels, pingouin or SciPy; PyMC or Stan for Bayesian models.

## Gates (`checks.py`, 0 tokens)

```bash
python "<skill_dir>/scripts/checks.py" power --effect 0.4 --n 60 --audit-log .mnm/audits.jsonl
python "<skill_dir>/scripts/checks.py" multitest --pvals pvals.txt --method holm --audit-log .mnm/audits.jsonl
```

`UNDERPOWERED` means a negative result cannot be claimed. `QUALIFY_CLAIM` means some raw wins do not survive correction for the number of tests. Field-specific checks (unit consistency, protocol compliance, contamination controls) go in `.mnm/tools/` and gate once validated with `checks.py custom --validate`.

## Reviewer adds

Outcome switching and analyses chosen after seeing data; forking paths; confounding and selection bias; regression to the mean; survivorship; missing data handled silently; pseudo-replication (repeated measures counted as independent); simulation results that depend on one seed or one parameter setting; a mismatch between the population studied and the population claimed.

## Socratic Questioner adds

What would the world look like if the hypothesis were false, and does the data rule that out? Which alternative causal path fits the same numbers? Would the result replicate in another lab, sample or season? Is the effect large enough to matter, not only to detect?

## Scout sources

PubMed, Semantic Scholar, OpenAlex, Cochrane reviews, replication projects and Retraction Watch, domain databases, preprint servers (bioRxiv, medRxiv, arXiv, SSRN), and established instruments or protocols.
