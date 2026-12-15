# MnM

**MnM: Make No Mistake.** Rigorous research: math, ML, software performance, science, quant.

[![CI](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg)](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml) ![v3.2.0](https://img.shields.io/badge/version-3.2.0-111216) [![MIT](https://img.shields.io/badge/licence-MIT-1f6fe5)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/panel-dark.png">
  <img alt="The MnM chat panel: the Referee rejects a churn-model claim, the Socratic Questioner asks, the Scout agrees; on the right every run, with the rejected run flagged." src="docs/readme/panel-light.png" width="860">
</picture>

Your agent tells you the new version is 30% faster. It is, because it skips half the work and the outputs changed. It proves a lemma, but the proof has a `sorry` in it, or proves a weaker statement than the one you asked for. It finds a significant effect, after twenty tests and no correction. The validation loss drops 9% because the scaler saw the validation rows.

MnM is a skill you install into your agent. It doesn't tell the agent how to think. It makes it much harder for the agent to fool you, or itself, about what it found.

## What it adds

- **Checks that don't need a model.** Each one leaves a receipt, and a `KILL` blocks the result.
  - **Math:** kernel-checks Lean 4 proofs (`lean-check`) and rejects `sorry`, new axioms and disabled kernel checks.
  - **Performance:** rejects a speed-up whose outputs changed (`equivalence`), and a "win" inside the noise (`bench-compare`).
  - **ML:** catches data leaks, group/temporal leaks, near-duplicates across splits and model judges that disagree with people (`audit.py`).
  - **Science:** catches underpowered studies (`power`) and uncorrected multiple tests (`multitest`).
  - **Quant:** deflates a backtest winner by the number of trials (`dsr`) and measures effective sample size when series overlap or correlate (`neff`).
- **Enforced, not suggested.** `install` adds an MnM tool server and guard hooks to Claude Code, Codex and Gemini CLI (Cursor, Antigravity and OpenCode get the skill without hooks). Each stage runs its review roles in parallel on the models you chose, and separate `topic`s can run parallel lines of work. The agent can't pick one reviewer, write a verdict itself, edit the records, or end its turn with unreviewed work, unanswered panel messages, or a hidden `KILL`. On first use, MnM asks which models to use and opens the chat panel in your browser.
- **Reviews that have to show their work.** A finding without a real `file:line`, receipt or derivation, a Scout source without a URL, or a Socratic Questioner "question" that is really a suggestion is sent back. If it still fails, it is marked rejected instead of recorded.
- **A Referee against success theater.** Models optimize for looking successful. The Referee is a hostile peer reviewer that sees the user's original goal, runs read-only checks itself, judges novelty against the Scout's findings, and goes through ten checks (swapped goal, weak baseline, unfair comparison, cherry-picking, success theater, noise, clear errors, not useful, overclaim, slop), saying what it looked at for each. It can't rubber-stamp: an `ACCEPT` that skips a check or hides a problem is sent back. Its `REJECT` counts as a `KILL` the agent must report. Referee models can be calibrated against known-answer anchors (`checks.py referee-anchor --batch`).
- **Questions that go somewhere.** Each round names the one open decision and caps at six testable, one-claim questions. Answer the Socratic Questioner (`mnm_memory answer`) and stage `followup` examines each answer: it asks a narrower question under it, or settles it with a reason. Debates between roles run only when they conflict (a `KILL`, a contradiction, prior work found) — where peers also answer open questions with evidence — and can be switched off with `"debate": false`.
- **A small team.** Four review roles, each fed a bias-separated packet (`memory.py packet`): the **Scout** finds what is already known, the **Reviewer** checks proofs, code and numbers, the **Referee** hunts for success theater, and the **Socratic Questioner** keeps asking what the result actually shows, as long as the questions keep changing decisions. Reviews can come from another model family, so they don't share your agent's blind spots.
- **A panel you can talk to.** Watch the live runs chart, Referee checklist, question tree, council cards, inline traced charts and per-session history, or step in directly: `@scout`, `@reviewer`, `@referee` or `@questioner` in the panel gets a reply from that role; anything else reaches the Builder before its turn ends. Includes cards for choosing models, confirming a plan or saving an API key to the OS vault (DPAPI, Keychain, Secret Service), and chimes when it needs you.
- **Memory that can change its mind.** Every claim is labelled measured, proved or untested. A proof counts only once it is checked. New contradicting evidence reopens a settled finding.
- **It asks before it guesses, and remembers what you said.** Consult opens with a short grill: 2 to 4 quick questions about the decisions that change the work (pick one, pick several, or yes/no in the panel), the agent's recommendation first. Your answers are saved as decisions, and corrections ("always X", "never Y") as standing rules, per project or for every project. Every reviewer sees them, so work that breaks one is flagged and nobody asks twice.
- **Any model OpenCode can run, free ones included.** Name models as `opencode:<provider>/<model>`. List cheap or free models and allow the Scout to use them (`--cheap-roles scout`) to save frontier tokens on searching; the Reviewer, Socratic Questioner and Referee always stay on your frontier models.
- **Room to grow.** Agents can write their own checks in `.mnm/tools/`. A new check is trusted only after it catches a planted error and passes a clean case (`checks.py custom --validate`).

Works with Claude Code, Codex, Gemini CLI, Cursor, Antigravity and OpenCode. Needs Python 3.9+ and Node 18+.

## Try it

```bash
npx -y github:8bitgfx/mnm install
npx -y github:8bitgfx/mnm setup
npx -y github:8bitgfx/mnm doctor
```

In Claude Code you can install it as a plugin instead (use one or the other, not both):

```text
/plugin install mnm --marketplace 8bitgfx/mnm
```

`setup` asks five things:

1. Which agents you use.
2. Where the chat panel should open.
3. Your best models, best first (say `claude-opus-5-5, Neon 4`).
4. Any cheaper models it may use for searching, or `none`.
5. Whether reviews should come from a different model family.

The answers are saved in `~/.mnm/config.json`. Run `setup` again any time to change them.

Then open your project and tell your agent one of these:

> Use mnm. Is this inequality true, and can we prove it in Lean?
>
> Use mnm. Make this parser faster without changing its output.
>
> Use mnm. Audit my data and plan the first experiment.
>
> Use mnm. Audit this trading strategy backtest for lookahead, selection bias and real sample size.
>
> Use mnm. Explain what this repo does, how it was measured and who should care.

## The swarm, inside T3 Code

A council plans and checks, managers split the work, cheap fast models build it, and you watch it all in a panel next to your chats. You need [T3 Code](https://github.com/pingdotgg/t3code) 0.1.16 or newer, git and Node 22.

Let your agent set it up. Paste this into any agent:

> Set up the MnM swarm for me. Run `npx -y github:8bitgfx/mnm swarm setup` (it can take 10 minutes, so run it in the background), fix anything it complains about, then tell me the steps it says only I can do.

It is safe to run again, for example after a T3 Code update. How it works: [docs/SWARM.md](docs/SWARM.md).

## Modes and domains

| Mode | For |
| :--- | :--- |
| **Consult** | A question or plan, nothing run yet |
| **Investigate** | Proving, measuring or testing something |
| **Appraise** | Explaining someone else's paper, repo or result: what it does, what it proves, the state of the art and who should care |

Each domain pack brings its own checks, the mistakes that field commonly makes, and the community tools it already trusts:

| Pack | Tools it uses |
| :--- | :--- |
| **Math** | Lean 4 + Mathlib, [lean-lsp-mcp](https://pypi.org/project/lean-lsp-mcp/), [lean4-skills](https://github.com/cameronfreer/lean4-skills), Kimina Lean Server, lean4checker and [nanoda](https://github.com/ammkrn/nanoda_lib) for independent rechecks, SymPy, Z3 |
| **Performance** | hyperfine, pyperf, criterion, samply, py-spy |
| **ML** | MnM's own leakage, near-duplicate and judge-agreement audits |
| **Science** | statsmodels, pingouin, PyMC, DoWhy, pint |
| **Quant** | MnM's own deflated-Sharpe and effective-sample checks; matched-risk baselines, point-in-time data |

Anything else uses the core alone: questioning, prior-art search, memory and review.

## How it works

1. **Understand first.** The agent states the problem, what "right" means and what would prove it wrong.
2. **Frame it more than one way.** For hard problems, 2 or 3 drafts are written without seeing each other. The Socratic Questioner asks where they disagree before the agent picks one.
3. **Pick the cheapest decisive method.** Derive it, look it up, simulate it or run it, whichever settles the question for the least cost.
4. **Check claims, not thinking.** Gates apply to what gets claimed. A result is only marked best once its receipts pass. The Watchdog (`ledger.py`, no model, no tokens) flags noise, overfitting and missing checks on every run.

## Questions

**Is it expensive?** The checks, the ledger and memory are plain Python and cost nothing. Reviews do use model calls, but only at checkpoints, and you pick the models.

**Can the agent skip it?** Not quietly. The hooks block the common shortcuts, and receipts and memory are hash-chained, so hand edits show up. An agent that deliberately deletes the hooks could still get around it; `doctor` reports missing hooks. Hosts without hooks (Cursor, OpenCode, Antigravity) get the skill only.

**Do I need Lean?** Only to formally prove things. Without it, `lean-check` says `INCONCLUSIVE` and the Reviewer checks derivations by hand.

**Does my data go anywhere?** MnM sends nothing anywhere. The chat panel is served from your own machine; it only fetches fonts and the math renderer from a CDN.

**Can I use the scripts on their own?** Yes:

```bash
python skills/mnm/scripts/checks.py lean-check --project . --file Main.lean --theorems main_thm
python skills/mnm/scripts/checks.py bench-compare --base old.json --cand new.json
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y
python skills/mnm/scripts/memory.py list --dir .mnm --status open
```

Each one has `--help`.

## For AI agents installing MnM

1. Ask the user which models MnM's reviewers should use, best first (for example `codex:gpt-6-luna, claude:claude-opus-5-5`). Never pick for them.
2. Run exactly:

```bash
npx -y github:8bitgfx/mnm install
npx -y github:8bitgfx/mnm setup --yes --frontier "<the user's answer>"
```

3. Quote the `MNM INSTALLED` and `MNM SETUP OK` lines back to the user. If setup prints `MNM_NEEDS_USER`, you skipped step 1.

## More

[The protocol the agent follows](skills/mnm/SKILL.md) · [How the repo is laid out](docs/ARCHITECTURE.md) · [Hosts, doctor and uninstall](docs/HOSTS.md)

Made by [8bitgfx](https://github.com/8bitgfx) and [aviadr1](https://github.com/aviadr1). MIT licence.
