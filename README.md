<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg">
    <img alt="MnM" src="brand/logo-on-light.svg" width="210">
  </picture>
</p>

<h3 align="center">Make No Mistake. A team of AIs that plans, builds and checks your code.</h3>

<p align="center">
  <a href="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg"></a>
  <a href="package.json"><img alt="Version 3.2.0" src="https://img.shields.io/badge/version-3.2.0-121415"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3E5FBF"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.gif">
    <img alt="The MnM panel from start to finish: a goal is typed in, the team plans, asks one question, builds in parallel, checks the work and ends with a result." src="docs/readme/hero-light.gif" width="808">
  </picture>
  <br>
  <sub>The real panel, playing sample data.</sub>
</p>

## Set it up

You need [T3 Code](https://github.com/pingdotgg/t3code) 0.1.16 or newer, git and Node 22 or newer. Paste this into your agent:

```text
Set up the MnM swarm for me. Run this in the background, it can take 10 minutes:
npx -y github:8bitgfx/mnm swarm setup
Fix anything it complains about.
Then tell me the steps it says only I can do.
```

Or run it yourself:

```bash
npx -y github:8bitgfx/mnm swarm setup
```

It ends with the one or two clicks only you can make. Run it again after a T3 Code update. Agents: read [AGENTS.md](AGENTS.md).

## How it works

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/how-dark.svg">
  <img alt="Four steps. 1, the council asks what it needs to know, then plans the work. 2, managers split the plan into small, clear jobs. 3, builders, which are cheap and fast models, write the code. 4, plain code and fresh eyes look for mistakes." src="docs/readme/how-light.svg" width="808">
</picture>
</p>

Finished work waits on its own branch. Nothing is merged or pushed. [More about the swarm](docs/SWARM.md)

### It asks before it builds

Tap an answer, or let the team decide. The chat shows who said what.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/ask-dark.gif">
  <img alt="The panel asks how people should log in. Someone picks a link by email, and the Lead plans it that way." src="docs/readme/ask-light.gif" width="402">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/chat-dark.png">
  <img alt="The team's chat: the Scout found a user table to reuse, the Questioner asked one question, and the Lead split the work into three parts." src="docs/readme/chat-light.png" width="402">
</picture>
</p>

### Your models, your limits

Pick the AIs for each job. See how much of each plan is left, and switch a company off when you want to save it.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/models-dark.gif">
  <img alt="Setup for one job: two models are tapped off, and power is set to Best." src="docs/readme/models-light.gif" width="402">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/usage-dark.gif">
  <img alt="Settings: each AI company with the percentage left and a switch. Codex is low, so it is switched off." src="docs/readme/usage-light.gif" width="402">
</picture>
</p>

### It doesn't trust its own work

Done means the checks passed. Anything that could not be checked is listed.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/check-dark.gif">
  <img alt="The last steps of a job: tests run, then a Reviewer and a Referee check the work, and the panel says Done." src="docs/readme/check-light.gif" width="402">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/trust-dark.svg">
  <img alt="How work is checked. 1, another AI writes hidden tests. 2, plain code runs them with your own tests, lint and types. 3, if something fails, a judge decides whether the code or the test is wrong. 4, reviewers must prove every problem they find." src="docs/readme/trust-light.svg" width="402">
</picture>
</p>

## Also here: the research skill

For proofs, benchmarks, experiments and studies, where a wrong answer is expensive. Your agent does the work. Reviewers and plain scripts try to prove it wrong.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/research-dark.png">
  <img alt="The research panel: the Referee rejects a claim that a churn model got better and says what is missing. The Scout agrees, and the user asks if anything is worth keeping." src="docs/readme/research-light.png" width="808">
</picture>
</p>

```bash
npx -y github:8bitgfx/mnm install
npx -y github:8bitgfx/mnm setup
npx -y github:8bitgfx/mnm doctor
```

Then tell your agent: `Use mnm. Make this parser faster without changing its output.`

Works with Claude Code, Codex, Gemini CLI, Cursor, Antigravity and OpenCode. Needs Python 3.9+ and Node 18+.

<details>
<summary><b>What it catches</b></summary>
<br>

These checks are plain Python. They use no AI and no tokens. A `KILL` blocks the result.

| Field | Caught |
| :--- | :--- |
| **Math** | Lean 4 proofs with `sorry`, new axioms or kernel checks turned off |
| **Performance** | Speed-ups that changed the output, and wins that are only noise |
| **ML** | Leaked data, near-duplicates across splits, AI judges that disagree with people |
| **Science** | Studies too small to show the effect, and many tests with no correction |
| **Quant** | Backtests picked from many tries, and samples that overlap |

Four reviewers do the rest, on models you choose: the **Scout** looks for what is already known, the **Reviewer** checks proofs, code and numbers, the **Referee** looks for success that isn't real, and the **Socratic Questioner** asks what the result really shows. A finding without a line, receipt or source is sent back.

</details>

<details>
<summary><b>Modes and fields</b></summary>
<br>

| Mode | For |
| :--- | :--- |
| **Consult** | A question or plan, nothing run yet |
| **Investigate** | Proving, measuring or testing something |
| **Appraise** | Explaining someone else's paper, repo or result |

| Pack | Tools it uses |
| :--- | :--- |
| [**Math**](skills/mnm/domains/math/DOMAIN.md) | Lean 4 + Mathlib, [lean-lsp-mcp](https://pypi.org/project/lean-lsp-mcp/), [lean4-skills](https://github.com/cameronfreer/lean4-skills), Kimina Lean Server, lean4checker, [nanoda](https://github.com/ammkrn/nanoda_lib), SymPy, Z3 |
| [**Performance**](skills/mnm/domains/perf/DOMAIN.md) | hyperfine, pyperf, criterion, samply, py-spy |
| [**ML**](skills/mnm/domains/ml/DOMAIN.md) | MnM's own leak, near-duplicate and judge checks |
| [**Science**](skills/mnm/domains/science/DOMAIN.md) | statsmodels, pingouin, PyMC, DoWhy, pint |
| [**Quant**](skills/mnm/domains/quant/DOMAIN.md) | MnM's own deflated-Sharpe and effective-sample checks |

Anything else uses the core alone: questions, prior work, memory and review.

</details>

<details>
<summary><b>Other ways to install and use it</b></summary>
<br>

As a Claude Code plugin, instead of `install` (use one, not both):

```text
/plugin install mnm --marketplace 8bitgfx/mnm
```

The checks also work alone. Each has `--help`:

```bash
python skills/mnm/scripts/checks.py bench-compare --base old.json --cand new.json
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y
```

More: [each agent, doctor and uninstall](docs/HOSTS.md) and [every setting](skills/mnm/references/setup.md).

</details>

## Questions

<details>
<summary><b>Does my code go anywhere?</b></summary>
<br>

MnM has no server of its own. Both panels run on your computer. The AIs you pick see the work you give them, as they always do, and some free models may learn from it; you can switch free models off. The swarm downloads public model scores, and the research panel loads fonts and a math renderer from a CDN.

</details>

<details>
<summary><b>What does it cost?</b></summary>
<br>

MnM is free. The AIs use the plans and keys you already have. Checks, records and memory are plain code and cost nothing.

</details>

<details>
<summary><b>Can my agent skip the research checks?</b></summary>
<br>

Not quietly. In Claude Code, Codex and Gemini CLI, hooks block the common shortcuts, and hand edits to the records show up. An agent that deletes the hooks on purpose could still get around them; `doctor` reports missing hooks. Cursor, Antigravity and OpenCode get the skill without hooks.

</details>

<details>
<summary><b>Do I need Lean?</b></summary>
<br>

Only for formal proofs. Without it, `lean-check` says `INCONCLUSIVE` and the Reviewer checks by hand.

</details>

---

[The swarm](docs/SWARM.md) · [The research skill](skills/mnm/SKILL.md) · [How the repo is laid out](docs/ARCHITECTURE.md) · [Brand](brand/BRAND.md)

Made by [8bitgfx](https://github.com/8bitgfx) and [aviadr1](https://github.com/aviadr1). [MIT licence](LICENSE).
