"""ledger.py: which runs count, the watchdog's alarms, and the champion."""
import csv
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from helpers import AUDIT, LEDGER, read_jsonl, run_py

import ledger
from audit import write_receipt


class TestLedger(unittest.TestCase):
    def test_invalid_runs_blocked_or_provisional_and_verified_keep(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            tsv = str(p / "experiments.tsv")
            alog = str(p / "audits.jsonl")

            # Generate a real PASS audit receipt
            clean_csv = p / "clean.csv"
            with open(clean_csv, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["x1", "y"])
                for i in range(40):
                    w.writerow([i % 7, i % 2])
            run_py(AUDIT, "leak-scan", "--csv", str(clean_csv), "--target", "y", "--audit-log", alog)

            r = run_py(LEDGER, "init", "--file", tsv, "--metric", "val_logloss", "--goal", "min", "--budget-s", "5.0",
                       "--min-delta", "0.005", "--dummy-val", "0.693", "--max-gap", "0.05",
                       "--split-type", "chronological", "--secondary-metric", "roc_auc", "--secondary-goal", "max",
                       "--audit-log", alog)
            self.assertIn("Initialized MnM ledger", r.stdout)

            # Full-scale baseline
            r1 = run_py(LEDGER, "log", "--file", tsv, "--exp", "exp01", "--metric-val", "0.3000",
                        "--train-val", "0.2800", "--n-seeds", "3", "--scale", "full", "--wall-s", "1.5",
                        "--secondary", "roc=0.910", "--hypothesis", "4-fold LGBM baseline")
            self.assertIn("[BASELINE]", r1.stdout)
            self.assertIn("WATCHDOG: OK", r1.stdout)

            # Invalid run with zero-wall + overfit + single-seed + non-sig MUST be BLOCKED, never KEEP
            r2 = run_py(LEDGER, "log", "--file", tsv, "--exp", "exp02", "--metric-val", "0.2500",
                        "--train-val", "0.1200", "--n-seeds", "1", "--scale", "full", "--wall-s", "0.0",
                        "--p-value", "0.12", "--hypothesis", "Leaky overfit blend")
            self.assertIn("[BLOCKED]", r2.stdout)
            self.assertNotIn("[KEEP]", r2.stdout)
            self.assertIn("ZERO_WALL_CHEAT", r2.stdout)
            self.assertIn("OVERFIT_GAP", r2.stdout)
            self.assertIn("SINGLE_SEED_FULL", r2.stdout)
            self.assertIn("NOT_SIGNIFICANT", r2.stdout)

            # Champion must remain exp01 (0.3000), NOT blocked exp02 (0.2500)
            st = run_py(LEDGER, "status", "--file", tsv).stdout
            self.assertIn("Champion (full): exp01 = 0.3000", st)

            # CALIBRATION_ONLY when primary improves but ROC stays flat
            r3 = run_py(LEDGER, "log", "--file", tsv, "--exp", "exp03", "--metric-val", "0.2800",
                        "--train-val", "0.2600", "--n-seeds", "3", "--scale", "full", "--wall-s", "2.0",
                        "--secondary", "roc=0.910", "--p-value", "0.01", "--hypothesis", "Temperature scaling only")
            self.assertIn("[KEEP]", r3.stdout)
            self.assertIn("CALIBRATION_ONLY", r3.stdout)

            # INFO_GAIN ablation does NOT trigger STALL
            r4 = run_py(LEDGER, "log", "--file", tsv, "--exp", "exp04", "--metric-val", "0.2950", "--scale", "full",
                        "--kind", "ablation", "--wall-s", "1.0", "--hypothesis", "Drop kernel term ablation")
            self.assertIn("[INFO_GAIN]", r4.stdout)
            self.assertNotIn("STALL", r4.stdout)

            # Tiny scale NEVER compares against full or steals full Champion
            r5 = run_py(LEDGER, "log", "--file", tsv, "--exp", "exp05_tiny", "--metric-val", "0.1200", "--scale", "tiny",
                        "--wall-s", "0.4", "--hypothesis", "Fast 5% proxy baseline")
            self.assertIn("[BASELINE]", r5.stdout)
            st2 = run_py(LEDGER, "status", "--file", tsv).stdout
            self.assertIn("Champion (full): exp03 = 0.2800", st2)
            self.assertIn("Best (tiny): exp05_tiny = 0.1200", st2)

            # Safe init: refuses overwrite without --force, --resume keeps rows, --force archives backup
            refuse = run_py(LEDGER, "init", "--file", tsv, "--metric", "val_logloss", "--goal", "min", check=False)
            self.assertNotEqual(refuse.returncode, 0)

            res = run_py(LEDGER, "init", "--file", tsv, "--metric", "val_logloss", "--goal", "min", "--resume")
            self.assertIn("Resuming existing MnM ledger", res.stdout)
            self.assertIn("existing_runs=5", res.stdout)

            forced = run_py(LEDGER, "init", "--file", tsv, "--metric", "val_logloss", "--goal", "min", "--force")
            self.assertIn("Archived previous ledger", forced.stdout)
            self.assertEqual(len(list(p.glob("experiments.*.bak.tsv"))), 1)

    def test_bare_leak_checked_flag_rejected_without_audit_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            tsv = str(Path(tmp) / "experiments.tsv")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "logloss", "--goal", "min", "--min-delta", "0.001")
            run_py(LEDGER, "log", "--file", tsv, "--exp", "b0", "--metric-val", "0.50", "--scale", "full", "--n-seeds", "3", "--wall-s", "1.0", "--hypothesis", "base")
            r = run_py(LEDGER, "log", "--file", tsv, "--exp", "c1", "--metric-val", "0.40", "--scale", "full",
                       "--n-seeds", "3", "--wall-s", "1.0", "--leak-checked",
                       "--hypothesis", "Honor-system leak flag only")
            self.assertIn("[PROVISIONAL]", r.stdout)
            self.assertIn("UNVERIFIED_LEAK_FLAG", r.stdout)

    def test_legacy_karen_alarm_column_still_reads(self):
        with tempfile.TemporaryDirectory() as tmp:
            tsv = Path(tmp) / "e.tsv"
            run_py(LEDGER, "init", "--file", str(tsv), "--metric", "ll", "--goal", "min")
            tsv.write_text(tsv.read_text(encoding="utf-8").replace("\talarms", "\tkaren_alarm"), encoding="utf-8")
            base = ["log", "--file", str(tsv), "--wall-s", "1", "--scale", "mid"]
            run_py(LEDGER, *base, "--exp", "e0", "--metric-val", "0.5", "--secondary", "roc=0.90", "--hypothesis", "base")
            run_py(LEDGER, *base, "--exp", "e1", "--metric-val", "0.45", "--secondary", "roc=0.89", "--hypothesis", "shrink")
            rows = ledger.read_rows(str(tsv))
            self.assertNotIn("karen_alarm", rows[1])
            self.assertIn("CALIBRATION_ONLY", rows[1]["alarms"])


class TestWatchdogAutoPost(unittest.TestCase):
    def test_alarms_post_to_chat_with_next_step(self):
        with tempfile.TemporaryDirectory() as tmp:
            tsv = str(Path(tmp) / "e.tsv")
            chat_dir = str(Path(tmp) / ".mnm")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "ll", "--goal", "min")
            base = ["log", "--file", tsv, "--wall-s", "1", "--scale", "mid", "--chat-dir", chat_dir]
            run_py(LEDGER, *base, "--exp", "e0", "--metric-val", "0.5", "--secondary", "roc=0.90", "--hypothesis", "base")
            self.assertFalse((Path(chat_dir) / "messages.jsonl").exists(), "clean runs must not post")
            r = run_py(LEDGER, *base, "--exp", "e1", "--metric-val", "0.45", "--secondary", "roc=0.89", "--hypothesis", "shrinkage")
            self.assertIn("CALIBRATION_ONLY", r.stdout)
            msgs = read_jsonl(Path(chat_dir) / "messages.jsonl")
            self.assertEqual(len(msgs), 1)
            self.assertEqual(msgs[0]["who"], "watchdog")
            self.assertEqual(msgs[0]["exp_id"], "e1")
            self.assertEqual(msgs[0]["provenance"], "deterministic_watchdog")
            self.assertIn("Platt", msgs[0]["text"])


class TestRunsThatMayNotBeCrowned(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tsv = str(Path(tmp.name) / "runs.tsv")
        self.alog = str(Path(tmp.name) / "audits.jsonl")
        run_py(LEDGER, "init", "--file", self.tsv, "--metric", "loss", "--goal", "min", "--min-delta", "1e-9")

    def args(self, exp, val, *more):
        return ("log", "--file", self.tsv, "--exp", exp, "--metric-val", str(val), "--wall-s", "1", "--hypothesis", "x", *more)

    def log(self, *a, **kw):
        return run_py(LEDGER, *self.args(*a), **kw)

    def receipt(self, check, verdict):
        out = {"check": check, "verdict": verdict}
        write_receipt(self.alog, out)
        return out["audit_id"]

    def test_a_broken_number_is_a_crash_not_the_baseline(self):
        self.assertIn("[CRASH]", self.log("a", "nan").stdout)
        self.assertIn("[BASELINE]", self.log("b", 0.5).stdout)
        r = self.log("c", 0.4, "--p-value", "nan", check=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--p-value", r.stderr)

    def test_small_losses_keep_their_digits(self):
        self.log("a", 4e-7)
        self.assertEqual(float(ledger.read_rows(self.tsv)[0]["metric_val"]), 4e-7)

    def test_force_decision_does_not_crown_a_run_with_a_failed_audit(self):
        self.receipt("leak_scan", "KILL")
        self.assertNotIn("[KEEP]", self.log("a", 0.1, "--audit-log", self.alog, "--force-decision", "KEEP").stdout)
        self.assertIn("[PROVISIONAL]", self.log("b", 0.2, "--audit-log", self.alog).stdout, "no baseline that leaks")

    def test_one_receipt_id_proves_no_more_than_its_check(self):
        good, power = self.receipt("leak_scan", "PASS"), self.receipt("power", "PASS")
        self.assertEqual(ledger.verify_audit_log(self.alog, good)[0], "VERIFIED")
        self.assertEqual(ledger.verify_audit_log(self.alog, power)[0], "MISSING", "a power calculation looks for no leak")
        self.receipt("duplicates", "KILL")
        self.assertEqual(ledger.verify_audit_log(self.alog, good)[0], "KILL")

    def test_a_counterexample_blocks(self):
        self.receipt("leak_scan", "PASS")
        self.receipt("counterexample", "KILL")
        self.assertEqual(ledger.verify_audit_log(self.alog), ("KILL", "counterexample"))

    def test_the_report_calls_only_an_audited_run_verified(self):
        self.log("a", 0.5)
        self.assertNotIn("Verified Champion", run_py(LEDGER, "report", "--file", self.tsv).stdout)

    def test_runs_that_end_together_make_one_baseline(self):
        procs = [subprocess.Popen([sys.executable, str(LEDGER), *self.args(f"p{i}", 5)], stdout=subprocess.DEVNULL) for i in range(12)]
        self.assertEqual([p.wait() for p in procs], [0] * 12)
        self.assertEqual([r["decision"] for r in ledger.read_rows(self.tsv)].count("BASELINE"), 1)
