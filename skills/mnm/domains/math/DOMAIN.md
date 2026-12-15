# Math pack

For proofs, derivations, bounds, identities, conjectures and the correctness of algorithms.

## Method, cheapest first

1. **Is it known?** Run `mnm_council` stage `consult` (the Scout looks it up) before proving anything substantial. Search Mathlib with LeanSearch, Loogle or LeanExplore, then arXiv, MathOverflow, OEIS (for sequences) and zbMATH.
2. **Try to break it.** Compute small cases and search for counterexamples before believing a claim: plain Python, SymPy for algebra and series, Hypothesis for random and edge inputs, `checks.py counterexample` (CrossHair) for rules about Python code, where it finds the rare input that random tries miss, Z3 or cvc5 for finite or arithmetic claims, Quint for steps that can happen in any order, SageMath or PARI/GP for number theory. One counterexample settles it. "Not confirmed", a timeout or a tool that would not start is unknown, never a pass. Record checked ranges as `discovery`, with their bounds.
3. **Prove it informally.** Record it with `memory.py add --kind proof --reopen-if "<what would break it>"`. It stays `claimed` until checked.
4. **Formalise what matters.** Results that other work will build on, or that the user will publish, go to Lean 4 + Mathlib and must pass the kernel check below. Smaller derivations can be checked by the Reviewer instead.

## Lean tooling (community, agent-friendly)

- **Install:** `elan` from https://lean-lang.org/install, then a `lake` project that depends on Mathlib (`lake exe cache get` downloads the build cache).
- **lean-lsp-mcp** gives the agent goals, diagnostics, hover and LeanSearch / Loogle from the Lean language server: `claude mcp add lean-lsp uvx lean-lsp-mcp` (or the same server in Codex, Gemini, Cursor).
- **lean4-skills** (cameronfreer/lean4-skills) is a proving workflow for agents: guided and autonomous proving, sorry filling, proof repair, axiom checks.
- **Kimina Lean Server** checks many proofs in parallel when you generate candidates in bulk.
- **Independent kernel recheck** for results that really matter: `lean4checker` replays the environment through the kernel, and `nanoda` (a Lean 4 type checker in Rust) checks an export without trusting Lean's own kernel.

## Gate

```bash
python "<skill_dir>/scripts/checks.py" lean-check --project <lake root> --file Proofs/Main.lean \
  --theorems main_thm,key_lemma --audit-log .mnm/audits.jsonl
```

`KILL` on any error, `sorry`/`admit`, new `axiom`, disabled kernel checks or `sorryAx`, and on `#eval` or macros in the checked file, which could forge the report: keep those in another file. `WARN` on axioms beyond `propext`, `Classical.choice`, `Quot.sound` (for example `Lean.ofReduceBool` from `native_decide`; allow it with `--allow-axioms` only when you accept trusting the compiler). On `PASS`, run `memory.py check --id <proof id> --by lean-check --evidence <audit_id>`.

A passing check proves the Lean statement, not your claim. The receipt includes each statement so the Reviewer can compare them. Better: have someone who did not write the proof write the statement, and pass it with `--expect "main_thm := <statement>"`. A theorem whose assumptions contradict each other also passes, so show one example that meets all of them.

## Reviewer adds

Statement fidelity (definitions match the informal ones; hypotheses are satisfiable, so the theorem is not vacuous; `Nat` subtraction and division by zero behave as intended); every case covered; constants and bounds tight where claimed; no circular use of the result.

## Socratic Questioner adds

Is this the interesting statement, or a special case of a known one? Which hypothesis is doing the work, and is it necessary? What is the extremal or boundary example? Does the proof idea generalise, and to what?
