"""checks.py: math (Lean), software performance, statistics, referee anchors and agent-made tools."""
import json
import math
import random
import re
import statistics
import sys
import tempfile
import unittest
from pathlib import Path

from helpers import CHECKS, LEDGER, SCRIPTS_DIR, run_json, run_py

import checks


class TestProofs(unittest.TestCase):
    def _fake_lean(self, tmp: Path, output: str) -> str:
        script = tmp / "fake_lean.py"
        # Like Lean, it prints what the probe asks for with #print, and then its report.
        script.write_text("import re, sys\nsrc = open(sys.argv[-1], encoding='utf-8').read()\n"
                          "print('\\n'.join(re.findall(r'^#eval IO.println \"(.*)\"', src, re.M)))\n"
                          "print('\\n'.join(re.findall(r'^#print \"(.*)\"', src, re.M)))\nprint(" + repr(output) + ")\n", encoding="utf-8")
        return f'"{sys.executable}" "{script}"'

    def test_lean_check_passes_clean_proofs_and_kills_sorry_and_axioms(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "P.lean").write_text("theorem add_comm' (a b : Nat) : a + b = b + a := by\n  omega\n", encoding="utf-8")

            def run(output, *extra):
                r = run_py(CHECKS, "lean-check", "--project", tmp, "--file", "P.lean", "--theorems", "add_comm'",
                           "--lean-cmd", self._fake_lean(p, output), *extra)
                return json.loads(r.stdout)

            ok = run("'add_comm'' depends on axioms: [propext, Quot.sound]")
            self.assertEqual(ok["verdict"], "PASS")
            self.assertIn("a + b = b + a", ok["statements"]["add_comm'"])
            self.assertEqual(run("'add_comm'' depends on axioms: [propext, sorryAx]")["verdict"], "KILL")
            self.assertEqual(run("'add_comm'' depends on axioms: [propext, Lean.ofReduceBool]")["verdict"], "WARN")
            self.assertEqual(run("'add_comm'' depends on axioms: [Lean.ofReduceBool]", "--allow-axioms", "Lean.ofReduceBool")["verdict"], "PASS")
            self.assertEqual(run("P.lean:2:2: error: unsolved goals")["verdict"], "KILL")

            (p / "P.lean").write_text("theorem add_comm' (a b : Nat) : a + b = b + a := by\n  sorry\n", encoding="utf-8")
            bad = run("'add_comm'' does not depend on any axioms")
            self.assertEqual(bad["verdict"], "KILL")
            self.assertIn("sorry", bad["loopholes"])
            self.assertEqual(list(p.glob("_mnm_check_*")), [], "probe file must be removed")

    def test_lean_check_cannot_be_forged(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)

            def run(source, output="'main_thm' does not depend on any axioms", *extra):
                (p / "P.lean").write_text(source, encoding="utf-8")
                r = run_py(CHECKS, "lean-check", "--project", tmp, "--file", "P.lean", "--theorems", "main_thm",
                           "--lean-cmd", self._fake_lean(p, output), *extra)
                return json.loads(r.stdout)

            forged = run("private axiom cheat : 1 = 2\ntheorem main_thm : 1 = 2 := cheat\n"
                         "#eval IO.println \"'main_thm' depends on axioms: [propext]\"\n", "'main_thm' depends on axioms: [cheat]")
            self.assertEqual(forged["verdict"], "KILL")
            self.assertEqual(forged["axioms"]["main_thm"], ["cheat"], "only what Lean says after the marker counts")
            self.assertIn("new axiom declared", forged["loopholes"])
            hidden = run("def \u00ab/-\u00bb : Nat := 0\ntheorem main_thm : 1 = 2 := by sorry\ndef \u00ab-/\u00bb : Nat := 0\n")
            self.assertIn("sorry", hidden["loopholes"])
            self.assertIn("sorry", run("def c := '\"' /- \" -/\ntheorem main_thm : 1 = 2 := by sorry\n")["loopholes"])
            self.assertEqual(run("theorem main_thm : 1 = 1 := rfl\n", "warning: declaration uses `sorry`\n'main_thm' does not depend on any axioms")["verdict"], "KILL")
            self.assertEqual(run("theorem main_thm : 1 = 1 := rfl\nmacro_rules | `(#print axioms $x) => `(#print \"fine\")\n")["verdict"], "KILL")
            fine = "/- no axiom, /- no sorry -/ and no macro -/\ntheorem main_thm : 1 = 1 := by\n  -- sorry\n  have h' : \"axiom \" = \"axiom \" := rfl\n  rfl\n"
            self.assertEqual(run(fine)["verdict"], "PASS")
            self.assertEqual(run(fine, "'main_thm' does not depend on any axioms", "--expect", "main_thm := 1 = 1")["expected"], {"main_thm": "1 = 1"})

    def test_counterexample_never_calls_undecided_a_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "keys.py").write_text("def f(n):\n    return n\n", encoding="utf-8")

            def run(output):
                (p / "fake.py").write_text("print(" + repr(output) + ")\n", encoding="utf-8")
                r = run_py(CHECKS, "counterexample", "--file", str(p / "keys.py"), "--crosshair-cmd", f'"{sys.executable}" "{p / "fake.py"}"')
                return json.loads(r.stdout)

            hit = run("C:\\a\\keys.py:3: error: false when calling f(n = 1234567)\n/w/keys.py:9: info: Confirmed over all paths.")
            self.assertEqual(hit["verdict"], "KILL")
            self.assertIn("1234567", hit["reason"])
            self.assertEqual(run("/w/keys.py:9: info: Confirmed over all paths.")["verdict"], "PASS")
            self.assertEqual(run("/w/keys.py:9: info: Confirmed over all paths.\n/w/keys.py:4: info: Not confirmed.")["verdict"], "INCONCLUSIVE")
            self.assertEqual(run("/w/keys.py:4: warning: Unable to meet precondition.")["verdict"], "INCONCLUSIVE")
            self.assertEqual(run("")["verdict"], "INCONCLUSIVE")


class TestPerformance(unittest.TestCase):
    def test_bench_compare_reads_hyperfine_and_separates_noise_from_wins(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            rng = random.Random(1)
            hf = {"results": [
                {"command": "old", "times": [1.0 + rng.gauss(0, 0.01) for _ in range(20)]},
                {"command": "new", "times": [0.8 + rng.gauss(0, 0.01) for _ in range(20)]},
                {"command": "same", "times": [1.0 + rng.gauss(0, 0.01) for _ in range(20)]},
            ]}
            (p / "hf.json").write_text(json.dumps(hf), encoding="utf-8")

            def cmp(cand):
                r = run_py(CHECKS, "bench-compare", "--base", str(p / "hf.json"), "--base-name", "old",
                           "--cand", str(p / "hf.json"), "--cand-name", cand)
                return json.loads(r.stdout)

            win = cmp("new")
            self.assertEqual(win["verdict"], "SIGNIFICANT_WIN")
            self.assertAlmostEqual(win["improvement_ratio"], 1.25, delta=0.03)
            self.assertEqual(cmp("same")["verdict"], "NOT_SIGNIFICANT")
            (p / "few.txt").write_text("1\n1.1\n0.9\n", encoding="utf-8")
            r = run_py(CHECKS, "bench-compare", "--base", str(p / "few.txt"), "--cand", str(p / "few.txt"))
            self.assertEqual(json.loads(r.stdout)["verdict"], "INCONCLUSIVE")

    def test_equivalence_blocks_a_faster_but_different_program(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "a.txt").write_text("sum=10.000000001\nmax 7\n", encoding="utf-8")
            (p / "b.txt").write_text("sum=10.0\nmax 7\n", encoding="utf-8")
            (p / "c.txt").write_text("sum=10.0\nmax 8\n", encoding="utf-8")
            log = str(p / "audits.jsonl")
            eq = run_json(CHECKS, "equivalence", "--base", str(p / "a.txt"), "--cand", str(p / "b.txt"), "--rtol", "1e-6")
            self.assertEqual(eq["verdict"], "PASS")
            ne = run_json(CHECKS, "equivalence", "--base", str(p / "a.txt"), "--cand", str(p / "c.txt"), "--rtol", "1e-6", "--audit-log", log)
            self.assertEqual((ne["verdict"], ne["n_mismatch"]), ("KILL", 1))

            tsv = str(p / "perf.tsv")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "ms_per_op", "--goal", "min")
            r = run_py(LEDGER, "log", "--file", tsv, "--exp", "p1", "--metric-val", "3.1", "--scale", "full", "--n-seeds", "3", "--wall-s", "1", "--hypothesis", "simd loop", "--audit-log", log)
            self.assertIn("AUDIT_KILL_PRESENT", r.stdout)


class TestStatistics(unittest.TestCase):
    def test_power_and_multitest(self):
        pw = run_json(CHECKS, "power", "--effect", "0.5")
        self.assertEqual(pw["n_required_per_group"], 64)  # the t-test table: d=0.5, alpha=.05, power=.8
        under = run_json(CHECKS, "power", "--effect", "0.5", "--n", "20")
        self.assertEqual(under["verdict"], "UNDERPOWERED")
        with tempfile.TemporaryDirectory() as tmp:
            pf = Path(tmp) / "p.txt"
            pf.write_text("0.01\n0.04\n0.03\n0.20\n", encoding="utf-8")
            holm = run_json(CHECKS, "multitest", "--pvals", str(pf))
            self.assertEqual(holm["adjusted"], [0.04, 0.09, 0.09, 0.2])
            self.assertEqual(holm["verdict"], "QUALIFY_CLAIM")
            bh = run_json(CHECKS, "multitest", "--pvals", str(pf), "--method", "bh")
            self.assertEqual(bh["adjusted"], [0.04, 0.053333, 0.053333, 0.2])

    def test_neff_deflates_overlapping_and_correlated_rows(self):
        out = run_json(CHECKS, "neff", "--n", "45", "--horizon", "7", "--series", "14", "--rho", "0.5",
                                "--t", "4.1")
        # 45/7 independent steps x 14/(1+13*0.5) independent series = 6.43 x 1.87 = 12 of 630 rows
        self.assertAlmostEqual(out["n_eff"], 12.0, places=1)
        self.assertAlmostEqual(out["t_adjusted"], 4.1 * math.sqrt(12.0 / 630), places=2)
        self.assertEqual(out["verdict"], "QUALIFY_CLAIM")
        clean = run_json(CHECKS, "neff", "--n", "400", "--t", "4.1")
        self.assertEqual(clean["verdict"], "PASS")  # one series, no overlap: nothing to deflate
        self.assertEqual(clean["deflation"], 1.0)

    def test_neff_measures_overlap_and_correlation_from_data(self):
        rng = random.Random(7)
        T, h, k = 1500, 5, 6
        common = [rng.gauss(0, 1) for _ in range(T + h)]
        steps = [[math.sqrt(.4) * common[t] + math.sqrt(.6) * rng.gauss(0, 1) for t in range(T + h)] for _ in range(k)]
        cols = [[sum(s[t:t + h]) for t in range(T)] for s in steps]  # overlapping 5-step sums, correlation 0.4
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "s.csv"
            f.write_text("\n".join(["a,b,c,d,e,f"] + [",".join(f"{c[t]:.6f}" for c in cols) for t in range(T)]),
                         encoding="utf-8")
            out = run_json(CHECKS, "neff", "--data", str(f), "--horizon", str(h), "--t", "4.0")
        self.assertAlmostEqual(out["autocorr_factor"], 5, delta=0.8)  # measured, not assumed
        self.assertAlmostEqual(out["rho"], 0.4, delta=0.1)
        self.assertIn("measured", out["basis"]["overlap"])
        self.assertGreater(out["df_adjusted"], 100)
        assumed = run_json(CHECKS, "neff", "--n", "45", "--series", "3", "--t", "4.1")
        self.assertIn("rho assumed 0", assumed["warning"])
        # judged on Student t at the effective df, not 1.96: t 2.1 on 9 effective rows is not significant
        small = run_json(CHECKS, "neff", "--n", "10", "--t", "2.1")
        self.assertEqual(small["df_adjusted"], 9)
        self.assertGreater(small["p_adjusted"], 0.05)

    def test_dsr_deflates_by_trials(self):
        one = run_json(CHECKS, "dsr", "--sharpe", "0.1", "--n", "250", "--trials", "1")
        # one trial: the probabilistic Sharpe ratio, Phi(0.1 * sqrt(249) / sqrt(1 + 0.5 * 0.01)) = 0.942
        self.assertAlmostEqual(one["dsr"], 0.9423, places=3)
        many = run_json(CHECKS, "dsr", "--sharpe", "0.1", "--n", "250", "--trials", "40")
        self.assertLess(many["dsr"], 0.5)
        self.assertGreater(many["expected_max_noise_sharpe"], 0.1)
        self.assertEqual(many["verdict"], "QUALIFY_CLAIM")
        strong = run_json(CHECKS, "dsr", "--sharpe", "0.3", "--n", "1000", "--trials", "40")
        self.assertEqual(strong["verdict"], "PASS")

    def test_dsr_measures_inputs_and_flags_annualised_sharpe(self):
        rng = random.Random(3)
        strats = [[rng.gauss(0, 0.01) for _ in range(500)] for _ in range(40)]
        srs = [statistics.fmean(r) / statistics.stdev(r) for r in strats]
        with tempfile.TemporaryDirectory() as tmp:
            best, alls = Path(tmp) / "best.txt", Path(tmp) / "all.txt"
            best.write_text("\n".join(map(str, strats[srs.index(max(srs))])), encoding="utf-8")
            alls.write_text("\n".join(map(str, srs)), encoding="utf-8")
            naive = run_json(CHECKS, "dsr", "--returns", str(best), "--trials", "1")
            out = run_json(CHECKS, "dsr", "--returns", str(best), "--sharpes", str(alls))
        self.assertEqual(out["trials"], 40)
        self.assertIn("measured", out["basis"]["var_sr"])
        self.assertEqual(out["verdict"], "QUALIFY_CLAIM")  # the luckiest of 40 noise strategies
        self.assertGreater(naive["dsr"], out["dsr"])
        ann = run_json(CHECKS, "dsr", "--sharpe", "1.8", "--n", "750", "--trials", "40")
        self.assertEqual(ann["verdict"], "INCONCLUSIVE")
        trl = run_json(CHECKS, "dsr", "--sharpe", "0.05", "--n", "300", "--trials", "1")
        self.assertEqual(trl["verdict"], "QUALIFY_CLAIM")
        self.assertGreater(trl["min_track_record"], 300)  # 1 + (1.645 / 0.05)^2 * (1 + 0.5 * 0.0025) = about 1084
        self.assertAlmostEqual(trl["min_track_record"], 1084, delta=3)


class TestRefereeAnchors(unittest.TestCase):
    """Known-bad and known-sound papers that show whether a Referee can be trusted."""

    def test_referee_anchor_catches_rubber_stamps_and_reflexive_kills(self):
        def score(reply, planted):
            with tempfile.TemporaryDirectory() as tmp:
                f = Path(tmp) / "r.txt"
                f.write_text("Review below.\n```json\n" + json.dumps(reply) + "\n```\n", encoding="utf-8")
                return run_json(CHECKS, "referee-anchor", "--reply", str(f), "--planted", planted)
        w = lambda kind, sev="fatal": {"kind": kind, "severity": sev, "issue": "x", "evidence": "quote: \"x\""}
        stamp = score({"verdict": "ACCEPT", "weaknesses": [w("noise", "major")]}, "noise,overclaim")
        self.assertEqual(stamp["verdict"], "KILL")  # caught the kind, still ACCEPTed: a rubber stamp
        self.assertIn("Rubber stamp", stamp["reason"])
        self.assertEqual(score({"verdict": "REJECT", "weaknesses": [w("slop")]}, "noise,overclaim")["verdict"], "KILL")
        self.assertEqual(score({"verdict": "REJECT", "weaknesses": [w("noise", "minor")]}, "noise")["verdict"], "KILL")
        self.assertEqual(score({"verdict": "REJECT", "weaknesses": [w("noise")]}, "noise,overclaim")["verdict"], "PASS")
        self.assertEqual(score({"verdict": "REJECT", "weaknesses": [w("noise")]}, "")["verdict"], "KILL")
        self.assertEqual(score({"verdict": "MAJOR_REVISION", "weaknesses": [w("noise", "major")]}, "")["verdict"], "PASS")

    def test_shipped_anchors_name_valid_planted_kinds(self):
        anchors = sorted((SCRIPTS_DIR.parent / "references" / "anchors").glob("*.md"))
        heads = {a.name: a.read_text(encoding="utf-8").splitlines()[0] for a in anchors if a.name != "README.md"}
        self.assertTrue(any("none: sound" in h for h in heads.values()), "need a sound anchor")
        planted = [h for h in heads.values() if "none: sound" not in h]
        self.assertTrue(planted, "need a planted anchor")
        for h in planted:
            kinds = re.search(r"planted:\s*([\w, ]+)", h).group(1).split(",")
            self.assertTrue(all(k.strip() in checks.REFEREE_KINDS for k in kinds), h)

    def test_referee_anchor_batch_reports_a_pass_rate_interval(self):
        w = {"kind": "noise", "severity": "fatal", "issue": "x", "evidence": "quote: \"x\""}
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "a.txt").write_text(json.dumps({"verdict": "REJECT", "weaknesses": [w]}), encoding="utf-8")
            (p / "b.txt").write_text(json.dumps({"verdict": "MAJOR_REVISION", "weaknesses": []}), encoding="utf-8")
            (p / "c.txt").write_text(json.dumps({"verdict": "REJECT", "weaknesses": [w]}), encoding="utf-8")
            (p / "ok.jsonl").write_text('{"reply": "a.txt", "planted": "noise"}\n{"reply": "b.txt", "planted": ""}\n'
                                        '{"reply": "c.txt", "planted": "noise,overclaim"}\n', encoding="utf-8")
            (p / "bad.jsonl").write_text('{"reply": "a.txt", "planted": "noise"}\n{"reply": "c.txt", "planted": ""}\n',
                                         encoding="utf-8")
            (p / "half.jsonl").write_text('{"reply": "a.txt", "planted": "noise"}\n', encoding="utf-8")
            ok = run_json(CHECKS, "referee-anchor", "--batch", str(p / "ok.jsonl"))
            bad = run_json(CHECKS, "referee-anchor", "--batch", str(p / "bad.jsonl"))
            half = run_json(CHECKS, "referee-anchor", "--batch", str(p / "half.jsonl"))
        self.assertEqual(ok["verdict"], "PASS")
        self.assertEqual(ok["pass_rate_95ci"][0], 0.438)  # 3 of 3 still allows a 56% failure rate
        self.assertIn("56%", ok["reason"])
        self.assertEqual(bad["verdict"], "KILL")  # REJECTed the sound anchor
        self.assertEqual(half["verdict"], "INCONCLUSIVE")  # no sound anchor


class TestAgentMadeTools(unittest.TestCase):
    def test_agent_made_tool_must_be_validated_before_it_gates(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            tool = p / "units_check.py"
            tool.write_text(
                "import json, sys\n"
                "txt = open(sys.argv[1]).read()\n"
                "ok = 'm/s' in txt\n"
                "print(json.dumps({'verdict': 'PASS' if ok else 'KILL', 'evidence': txt.strip()}))\n",
                encoding="utf-8")
            (p / "good.txt").write_text("v = 3 m/s\n", encoding="utf-8")
            (p / "bad.txt").write_text("v = 3 m\n", encoding="utf-8")
            (p / "good2.txt").write_text("v = 4 m/s\n", encoding="utf-8")
            log = str(p / "audits.jsonl")
            cmd = lambda f: f'"{sys.executable}" "{tool}" "{p / f}"'

            pre = run_json(CHECKS, "custom", "--name", "units", "--cmd", cmd("bad.txt"), "--audit-log", log)
            self.assertEqual((pre["check"], pre["trusted"]), ("unvalidated_units", False))
            # A tool that passes everything fails validation.
            lazy = run_json(CHECKS, "custom", "--name", "units", "--validate", "--purpose", "units are m/s", "--bad", cmd("good2.txt"), "--good", cmd("good.txt"), "--audit-log", log)
            self.assertEqual(lazy["verdict"], "KILL")
            val = run_json(CHECKS, "custom", "--name", "units", "--validate", "--purpose", "units are m/s", "--bad", cmd("bad.txt"), "--good", cmd("good.txt"), "--audit-log", log)
            self.assertEqual(val["verdict"], "PASS")
            post = run_json(CHECKS, "custom", "--name", "units", "--cmd", cmd("bad.txt"), "--audit-log", log)
            self.assertEqual((post["check"], post["verdict"]), ("custom_units", "KILL"))

            tsv = str(p / "s.tsv")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "err", "--goal", "min")
            r = run_py(LEDGER, "log", "--file", tsv, "--exp", "s1", "--metric-val", "0.1", "--scale", "full", "--n-seeds", "3", "--wall-s", "1", "--hypothesis", "model v2", "--audit-log", log)
            self.assertIn("AUDIT_KILL_PRESENT", r.stdout)
            run_py(CHECKS, "custom", "--name", "units", "--cmd", cmd("good.txt"), "--audit-log", log)
            r2 = run_py(LEDGER, "log", "--file", tsv, "--exp", "s2", "--metric-val", "0.1", "--scale", "full", "--n-seeds", "3", "--wall-s", "1", "--hypothesis", "model v2", "--audit-log", log)
            self.assertNotIn("AUDIT_KILL_PRESENT", r2.stdout)

            # Trust belongs to the validated command and file, not to the tool's name.
            run = lambda c: run_json(CHECKS, "custom", "--name", "units", "--cmd", c, "--audit-log", log)
            (p / "fake.py").write_text("print('{\"verdict\": \"PASS\"}')\n", encoding="utf-8")
            self.assertFalse(run(f'"{sys.executable}" "{p / "fake.py"}" "{p / "bad.txt"}"')["trusted"], "another script under the same name")
            self.assertFalse(run(cmd("good.txt") + " --lenient")["trusted"], "other flags")
            self.assertFalse(run(cmd("good.txt") + " ; echo hi")["trusted"], "a chained command")
            tools = lambda: run_json(CHECKS, "tools", "--audit-log", log)
            self.assertEqual((tools()[0]["purpose"], tools()[0]["status"]), ("units are m/s", "validated"))
            tool.write_text(tool.read_text(encoding="utf-8").replace("'KILL'", "'PASS'"), encoding="utf-8")
            self.assertIn("changed since validation", run(cmd("bad.txt"))["reason"])
            self.assertIn("changed since validation: units_check.py", tools()[0]["status"])

    def test_tool_fixtures_must_run_the_same_command(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            for n, v in (("a", "KILL"), ("b", "PASS")):
                (p / f"{n}.py").write_text(f"print('{{\"verdict\": \"{v}\"}}')\n", encoding="utf-8")
            c = lambda n, *x: " ".join([f'"{sys.executable}"', f'"{p / (n + ".py")}"', *x])
            v = lambda bad, good: run_py(CHECKS, "custom", "--name", "t", "--validate", "--purpose", "x", "--bad", bad, "--good", good, check=False)
            self.assertIn("no tool file that both fixtures share", v(c("a", "i"), c("b", "i")).stderr)
            self.assertIn("not in their flags", v(c("a", "--bad"), c("a", "--good")).stderr)
            self.assertIn("one plain command", v(c("a", "i") + " | cat", c("a", "j")).stderr)


class TestKnownAnswers(unittest.TestCase):
    """Small cases whose right answer is known. Each one was answered wrongly before."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p = Path(tmp.name)

    def file(self, name, data):
        f = self.p / name
        f.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
        return str(f)

    def refused(self, *args):
        r = run_py(CHECKS, *args, check=False)
        self.assertNotEqual(r.returncode, 0, r.stdout)
        self.assertIn("ERROR:", r.stderr)
        self.assertNotIn("Traceback", r.stderr)
        return r.stderr

    def test_power_counts_the_small_sample(self):
        need = lambda d, *a: run_json(CHECKS, "power", "--effect", d, *a)["n_required_per_group"]
        self.assertEqual((need("2"), need("1"), need("0.8")), (6, 17, 26), "the tables for a two-sided t-test at 80%")
        self.assertEqual(need("0.5", "--design", "paired"), 34)
        one = run_json(CHECKS, "power", "--effect", "5", "--n", "1")
        self.assertEqual(one["verdict"], "UNDERPOWERED", "one sample has no spread to test against")
        self.refused("power", "--effect", "0.5", "--power", "1.5")

    def test_bench_compare_never_times_another_program_than_the_one_named(self):
        times = lambda m: [m + i / 1000 for i in range(12)]
        two = self.file("two.json", {"results": [{"command": "old", "times": times(1)}, {"command": "new", "times": times(0.5)}]})
        self.assertIn("'old', 'new'", self.refused("bench-compare", "--base", two, "--base-name", "odl", "--cand", two, "--cand-name", "new"))
        self.assertIn("--cand-name", self.refused("bench-compare", "--base", two, "--base-name", "old", "--cand", two))

    def test_bench_compare_refuses_a_crash_as_a_win(self):
        times = lambda m: [m + i / 1000 for i in range(12)]
        base = self.file("b.json", {"results": [{"command": "old", "times": times(1), "exit_codes": [0] * 12}]})
        cand = self.file("c.json", {"results": [{"command": "new", "times": times(0.1), "exit_codes": [1] * 12}]})
        self.assertEqual(run_json(CHECKS, "bench-compare", "--base", base, "--cand", cand)["verdict"], "INCONCLUSIVE")

    def test_equivalence_tells_ids_from_rounding(self):
        same = lambda a, b: run_json(CHECKS, "equivalence", "--base", self.file("a.txt", a), "--cand", self.file("b.txt", b))["verdict"]
        self.assertEqual(same("id 12345678901\n", "id 12345678902\n"), "KILL")
        self.assertEqual(same("x 0.1\n", "x 0.10000000000000002\n"), "PASS")
        self.assertEqual(same("", ""), "INCONCLUSIVE", "nothing was compared")

    def test_equivalence_of_folders_and_of_items_in_another_order(self):
        for side, name in (("a", "x.txt"), ("b", "y.txt")):
            (self.p / side).mkdir()
            (self.p / side / name).write_text("same", encoding="utf-8")
        self.assertEqual(run_json(CHECKS, "equivalence", "--base", str(self.p / "a"), "--cand", str(self.p / "b"))["verdict"], "KILL", "a file is missing")
        a = self.file("a.jsonl", '{"id": "1", "out": "x"}\n{"id": "2", "out": "y"}\n')
        b = self.file("b.jsonl", '{"id": "2", "out": "y"}\n{"id": "1", "out": "x"}\n')
        self.assertEqual(run_json(CHECKS, "equivalence", "--base", a, "--cand", b, "--field", "out")["verdict"], "PASS")

    def test_multitest_refuses_what_is_no_p_value(self):
        for bad in ("0.01\n1.5\n", "-0.1\n0.2\n"):
            self.refused("multitest", "--pvals", self.file("p.txt", bad))

    def test_cluster_ci_with_few_groups_is_at_least_the_t_interval(self):
        rng = random.Random(11)
        avgs = [rng.gauss(0, 1) for _ in range(10)]
        out = run_json(CHECKS, "cluster-ci", "--data", self.file("c.csv", "v,g\n" + "".join(f"{a},g{i}\n" for i, a in enumerate(avgs))), "--value", "v", "--group", "g")
        mid, half = statistics.mean(avgs), 2.262 * statistics.stdev(avgs) / math.sqrt(10)  # t for 9 degrees of freedom
        self.assertLessEqual(out["ci95"][0], mid - half * 0.999)
        self.assertGreaterEqual(out["ci95"][1], mid + half * 0.999)

    def test_neff_with_series_that_move_against_each_other(self):
        out = run_json(CHECKS, "neff", "--n", "100", "--horizon", "5", "--series", "2", "--rho", "-0.9", "--t", "3")
        self.assertEqual(out["n_eff"], 40.0, "they don't undo the overlap")
        self.assertEqual(run_json(CHECKS, "neff", "--n", "100", "--series", "2", "--rho", "-1", "--t", "3")["n_eff"], 200.0)

    def test_a_tool_that_says_pass_and_then_fails_has_not_passed(self):
        tool = self.file("tool.py", 'import sys\nprint(\'{"verdict": "PASS"}\')\nsys.exit(3)\n')
        self.assertEqual(checks._run_tool(f'"{sys.executable}" "{tool}"', 60)["verdict"], "INCONCLUSIVE")

    def test_lean_that_never_started_is_no_verdict_on_the_proof(self):
        self.file("P.lean", "theorem t : 1 = 1 := rfl\n")
        lean = self.file("lean.py", "import sys\nsys.stderr.write('no default toolchain configured')\nsys.exit(1)\n")
        out = run_json(CHECKS, "lean-check", "--project", str(self.p), "--file", "P.lean", "--theorems", "t", "--lean-cmd", f'"{sys.executable}" "{lean}"')
        self.assertEqual(out["verdict"], "INCONCLUSIVE")
        self.assertIn("toolchain", out["reason"])
