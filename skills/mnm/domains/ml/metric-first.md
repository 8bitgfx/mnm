# Metric first: build the ruler before optimising

Use this when output quality is judged rather than computed: generated code, text, images or 3D, LLM fine-tunes, RL with shaped rewards. If the ruler is wrong, every later run optimises the wrong thing, so validate it before the first logged run.

1. **Split "good" into parts, cheapest first.**
   - Hard checks, as pass rates: it parses, it runs, it meets the format and constraints.
   - Automatic measures: similarity to a reference, structural statistics, cost or size.
   - Judged quality: a model judge with a fixed rubric, scoring each item.
   - Human picks: pairwise choices on a small set, which ground everything else.
2. **Calibrate the judge.** Have the user label 50 to 100 items that span good to bad. Two raters are better, because they measure the ceiling. Then run:
   ```bash
   python "<skill_dir>/scripts/audit.py" judge-agreement --judge judge.txt --human human.txt [--human2 human_b.txt] --audit-log .mnm/audits.jsonl
   ```
   Change the rubric until it reaches `PASS`. Calibrate on items you will never use for evaluation. A `KILL` blocks champions in the ledger.
   If a judge filters training data, score the eval with a different judge or with human picks. Otherwise the model learns the judge's blind spots, and the eval rewards them.
3. **Prefer comparisons.** For taste-based outputs, a pairwise win rate against a fixed baseline is more reliable than absolute scores.
4. **Freeze the ruler.** Commit the judge model id, prompt, rubric, render or run settings and seeds to git, and record it with `memory.py add --kind discovery` along with the receipt id. Changing any of it creates a new metric: start a new ledger file, because older runs are no longer comparable.
5. **One headline number.** Log one number to the ledger (for example pass rate × mean judged score, or win rate) and the rest as secondary metrics. Save per-item scores so `audit.py significance --goal max` can pair them (without it, lower counts as better).
6. **Check for leaks in any modality.** Run `audit.py near-dup` between training and eval prompts and between training and eval outputs, and also against any few-shot examples in the prompt. Character overlap misses paraphrases ("red fire truck" vs "toy fire engine"), so also hold out whole categories and check them with `audit.py groups`. To check images or 3D models, export a text form first (captions, perceptual hashes, source code). A base model's pretraining data can't be audited, so prefer eval items made after its cutoff.
7. **Re-check the judge as the model improves.** A model trained against a judge learns to fool it. Re-run `judge-agreement` on fresh outputs from the current champion before pre-ship, and whenever gains look too easy.

Then start the ledger (`ledger.py init`) with the step 5 metric.
