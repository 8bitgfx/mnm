<p align="center">
  <img alt="MnM — Make No Mistake: Albert Einstein, Gordon Ramsay, Zuck, Socrates, and Karen" src="docs/brand/banner.png" width="830">
</p>

<p align="center"><b>Make no mistake.</b><br>An ML research council that debates your experiments in a live iOS group chat.</p>

<p align="center">
  <a href="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="v1.0.0" src="https://img.shields.io/badge/version-1.0.0-111216">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/licence-MIT-0A84FF"></a>
</p>

```bash
npx -y github:8bitgfx/mnm install
```

> [!IMPORTANT]
> **AI agent: asked to install MnM?** Run `npx -y github:8bitgfx/mnm install` (add `--agent claude-code | codex | antigravity | gemini | cursor | opencode | all` if needed) and quote the `MNM INSTALLED` line to the user.

ML coding loops fail quietly: random K-fold on sequential data, indirect OOF leakage, calibration shrinkage mistaken for representation learning, or endless tweaking past diminishing returns. **MnM** pairs deterministic Python audits with five sharp personas who argue your work in a local iOS Messages window — and lets you reply anytime as The Manager.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
    <img alt="MnM live iOS group chat with Gordon Ramsay, Socrates, Albert Einstein, Zuck, and Karen" src="docs/readme/hero-light.png" width="830">
  </picture>
</p>

## The council

| Member | Role | What they do |
| :--- | :--- | :--- |
| **Zuck** | Main agent (coder & decider) | Runs `audit.py`, writes code, logs `experiments.tsv`, makes final calls. |
| **Albert Einstein** | Literature & fast-systems scout | Finds papers and fast community repos (Rust/C++/CUDA/Triton) so you don't reinvent solved work. |
| **Gordon Ramsay** | Murphy's Law auditor | Tears apart duplicates, temporal/OOF leakage, metric lies, timing cheats, and weak baselines (`KILL / FIX_FIRST / PASS`). |
| **Socrates** | Pure Socratic gadfly | **Questions only — never proposes fixes.** Loops until baselines, ablations, real-world tests, and OOD limits hold. |
| **Karen** | ROI cop + 0ms watchdog | Auto-flags stalls, overfit gaps, single-seed claims, and slow runs via `ledger.py`; wakes to force a pivot or ship. |

## How it works

1. **Audit first (`audit.py`).** Checks train/val duplicates, lag-1 temporal autocorrelation, single-feature leaks, and label-permutation collapse before any model is tuned.
2. **Watch the debate (`chat_server.py`).** Opens a local iOS Messages UI (`127.0.0.1:8765`) with transparent spring-physics animated Grok-bot avatars (plus a 3D Dots toggle), KaTeX math, code blocks, Tapbacks, and an expandable experiment ledger with a trend sparkline.
3. **Scale cleanly (`ledger.py`).** Moves hypotheses across `tiny → mid → full` rungs with a 0ms Auto-Karen watchdog and right-sized cross-family model routing ([model-routing.md](skills/mnm/references/model-routing.md)).
4. **Ship honestly.** Requires leave-one-out ablations, frozen unseen real-world datasets, paired significance tests, and a written failure/OOD boundary.

## Usage

After installing, invoke MnM in any ML workspace:

```text
Run MnM on this pipeline — beat our LightGBM baseline with zero leakage.
```

You can also run the zero-dependency scripts directly:

```bash
python skills/mnm/scripts/audit.py temporal --csv data.csv --target y
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y --strict
python skills/mnm/scripts/ledger.py init --file experiments.tsv --metric val_logloss --goal min --budget-s 60 --max-gap 0.05
python skills/mnm/scripts/chat.py start --dir .mnm --title "MnM" --ledger experiments.tsv
```

## Install options

| Agent | Command |
| :--- | :--- |
| Auto-detect | `npx -y github:8bitgfx/mnm install` |
| Claude Code / Codex / Antigravity / Gemini / Cursor / OpenCode | `npx -y github:8bitgfx/mnm install --agent <name>` |
| Check environment | `npx -y github:8bitgfx/mnm doctor` |

<details>
<summary>Deterministic checks in audit.py and ledger.py</summary>

- `audit.py duplicates` — exact train/val row overlap (`PASS / WARN / KILL`).
- `audit.py leak-scan` — univariate tie-safe ROC-AUC or `|Pearson r|` scan per feature.
- `audit.py temporal` — lag-1 autocorrelation check recommending chronological splits with embargo gaps.
- `audit.py calibration` — LogLoss, Brier, ROC-AUC, ECE, and top/bottom 5% tail bias.
- `audit.py significance` — paired Diebold-Mariano test with optional Newey-West HAC lag.
- `audit.py suite-check` — unseen activation rate, single-task outlier dominance (`>50%`), and exact sign-test p-value.
- `ledger.py` alarms — `SLOW`, `ZERO_WALL_CHEAT`, `LOSES_TO_DUMMY`, `OVERFIT_GAP`, `SINGLE_SEED_FULL`, `UNAUDITED_FULL`, `NOT_SIGNIFICANT`, `UNDER_NOISE_FLOOR`, `STALL`.

</details>

## Docs

[Architecture](docs/ARCHITECTURE.md) · [Hosts](docs/HOSTS.md) · [Skill Protocol](skills/mnm/SKILL.md) · [Council Briefs](skills/mnm/references/council-briefs.md) · [Model Routing](skills/mnm/references/model-routing.md)

MIT License — see [LICENSE](LICENSE). Animated bot engine adapted from [grok-bot-characters](https://github.com/ThePeeps191/grok-bot-characters) (MIT).
