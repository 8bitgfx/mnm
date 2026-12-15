# Appraise: explain an existing work

For "what does this repo, paper or result do, and does it matter?". The work is someone else's claim, so treat it like a claimed win: read, re-check what is cheap to re-check, and question the rest.

1. **Read the source, not the summary.** Clone the repo or get the paper. Find the core claim in the authors' own words, the code that implements it, and how it was measured (data, baselines, metric, number of runs, hardware).
2. **Rerun what is cheap.** Tests, the smallest benchmark, a notebook, a proof check. Mark each claim as reproduced, not reproduced, or not tried. Run the domain pack's checks on anything you can (`audit.py`, `checks.py`).
3. **Run `mnm_council` stage `appraise`** with the claim, what you reproduced and the files. It briefs the roles itself.
   - Scout: the state of the art for this problem, the closest prior work, and whether this is new.
   - Socratic Questioner: what the measurements establish, what they leave open, and the conditions where it must fail. Follow the chain while it pays (SKILL.md, step 4).
   - Reviewer and Referee: whether the evidence carries the authors' claim, and whether the work is worth having.
4. **Write the appraisal**, in plain words, short sentences:
   - **What it does:** the problem, the mechanism, and what a user gets.
   - **When it helps and when it doesn't:** the measured regimes, including where it loses or does nothing.
   - **How it was measured:** data, baselines, metric, runs, and what you reproduced.
   - **What that proves:** the narrow claim that survives, and what is still unproven.
   - **State of the art:** the best known alternatives and how this compares.
   - **Why it could matter:** what would move the frontier, under which conditions, and what evidence would show it.
   - **Who should care, and when:** the users or researchers who would adopt it, over what they use now.
5. **Save it.** Record reproduced numbers as `discovery`, open questions as `question`, and the Scout's sources as `source`, so a later Investigate session starts from them.
