# MnM Repository Rules

- Keep all runtime scripts under `skills/mnm/scripts/` strictly **Python 3.9+ stdlib only** (zero third-party pip packages) and `bin/mnm.mjs` **Node 18+ built-ins only**.
- Keep `skills/mnm/SKILL.md` lean (<5.5 KB) and each `skills/mnm/agents/*.md` focused (<3.6 KB); use progressive disclosure (`agents/`, `protocols/`, `domains/`, `memory.py packet`) instead of monolithic prompts.
- Every bug fix in `audit.py`, `ledger.py`, `memory.py`, `chat.py`, or `chat_server.py` MUST ship with a regression test in `tests/test_mnm.py`.
- Run `python -m unittest discover -s tests -v` and `node bin/mnm.mjs doctor` before committing.
