# Software performance pack

For making code faster, smaller or cheaper: latency, throughput, memory, build times, cost.

## Method

1. **Profile before optimising.** Find where the time goes: `samply` or `perf` (native), `py-spy` (Python), Tracy (games and real-time), browser and GPU profilers. Bound the payoff with Amdahl's law: speeding up a part that takes fraction `p` of the time can give at most `1/(1-p)`. Record the profile as `discovery`.
2. **Fix the ruler.** A realistic workload at several sizes (the ledger's `tiny` = microbenchmark, `mid` = component, `full` = end-to-end), release builds, the same machine, power settings and inputs for every version.
3. **Measure with a community harness:** `hyperfine --warmup 3 --runs 30 --export-json bench.json` for commands, `pyperf` for Python (run `pyperf system tune` first), `criterion` or `divan` for Rust, Google Benchmark for C++, Bencher to track results in CI.
4. **Prove it is faster and still right**, then log the run (metric such as `ms_per_op`, `--goal min`).

## Gates (`checks.py`, 0 tokens)

```bash
python "<skill_dir>/scripts/checks.py" equivalence --base out_old/ --cand out_new/ --rtol 1e-9 --audit-log .mnm/audits.jsonl
python "<skill_dir>/scripts/checks.py" bench-compare --base bench.json --base-name old --cand bench.json --cand-name new --min-effect 0.02 --audit-log .mnm/audits.jsonl
```

`equivalence` is the ledger gate: a version whose outputs changed is a different program, and `KILL` blocks it. `bench-compare` reads hyperfine JSON or raw samples and wins only when the whole 95% bootstrap CI clears `1 + min_effect`. For deeper correctness, add property tests (Hypothesis, proptest) or differential fuzzing against the old version.

## Reviewer adds

Dead-code elimination or constant folding in microbenchmarks; warm vs cold caches; debug vs release builds; CPU turbo, thermal throttling and laptop power modes; JIT and GC warm-up; different inputs or sizes between versions; I/O cached in one run only; a speed-up that only holds at one size; precision or semantics quietly changed.

## Socratic Questioner adds

Is this the bottleneck the user feels, or the one that was easy to measure? Does the gain survive at real sizes and on other hardware? Is there an algorithmic change (complexity, data layout, avoiding the work) that makes this micro-optimisation unnecessary?

## Scout sources

Existing faster libraries (often in Rust, C++ or SIMD), compiler flags and intrinsics, algorithm literature, database and systems papers, issue trackers of the libraries involved.
