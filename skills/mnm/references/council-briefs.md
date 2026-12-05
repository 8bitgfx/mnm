# MnM Council Briefs (Progressive Disclosure)

Each reviewer prompt lives in its own file so subagents load **only** their own mandate:

- **Euler (Prior-Art Scout):** [../agents/euler.md](../agents/euler.md)
- **Gordon Ramsay (Code & Math Falsifier):** [../agents/gordon-ramsay.md](../agents/gordon-ramsay.md)
- **Socrates (Questions Only):** [../agents/socrates.md](../agents/socrates.md)

**Karen (Watchdog, 0 tokens)** is not an LLM agent — alarms are emitted deterministically by [../scripts/ledger.py](../scripts/ledger.py) and posted automatically to chat when `--chat-dir .mnm` is passed.

Generate bias-separated, revision-stamped role packets with:

```bash
python "<skill_dir>/scripts/memory.py" packet --dir .mnm --role euler|gordon|socrates --ledger experiments.tsv --audit-log .mnm/audits.jsonl
```
