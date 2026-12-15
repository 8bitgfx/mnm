"""audit.py: leaks, duplicates, calibration, significance and judges, on tables, text and folders."""
import csv
import json
import random
import tempfile
import unittest
from pathlib import Path

from helpers import AUDIT, LEDGER, run_json, run_py


class TestTableAudits(unittest.TestCase):
    def test_duplicates_counts_affected_rows_and_column_order_independent(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            tr = p / "train.csv"
            va = p / "val.csv"
            with open(tr, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["x1", "x2", "y"])
                w.writerows([[1, 2, 0], [3, 4, 1]])
            with open(va, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["y", "x2", "x1"])
                for _ in range(10):
                    w.writerow([0, 2, 1])
                w.writerows([[1, 9, 9], [0, 8, 8]])
            dup = run_json(AUDIT, "duplicates", "--train", str(tr), "--val", str(va))
            self.assertEqual(dup["exact_overlap_rows"], 10)
            self.assertEqual(dup["unique_overlap_hashes"], 1)
            self.assertGreater(dup["val_overlap_pct"], 80.0)
            self.assertEqual(dup["verdict"], "KILL")

    def test_group_overlap_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            tr = p / "tr.csv"
            va = p / "va.csv"
            tr.write_text("user_id,x,y\nu1,10,0\nu2,20,1\n", encoding="utf-8")
            va.write_text("user_id,x,y\nu1,99,0\nu3,30,1\n", encoding="utf-8")
            out = run_json(AUDIT, "groups", "--train", str(tr), "--val", str(va), "--group-col", "user_id")
            self.assertEqual(out["overlap_groups"], 1)
            self.assertEqual(out["affected_val_rows"], 1)
            self.assertEqual(out["verdict"], "KILL")

    def test_leak_scan_non_numeric_target_categorical_and_inconclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            cat_csv = p / "cat.csv"
            with open(cat_csv, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["row_id", "status_leak", "noise", "label"])
                for i in range(60):
                    lbl = "fraud" if i % 2 == 0 else "legit"
                    status = "chargeback" if lbl == "fraud" else "settled"
                    w.writerow([f"id_{i}", status, i % 5, lbl])
            res = run_json(AUDIT, "leak-scan", "--csv", str(cat_csv), "--target", "label")
            self.assertEqual(res["verdict"], "KILL")
            self.assertIn("status_leak", [d["feature"] for d in res["flagged"]])
            self.assertIn("row_id", res["high_cardinality_id_like"])

            tiny_csv = p / "tiny.csv"
            tiny_csv.write_text("x,y\n1,a\n2,b\n", encoding="utf-8")
            res_tiny = run_json(AUDIT, "leak-scan", "--csv", str(tiny_csv), "--target", "y")
            self.assertEqual(res_tiny["verdict"], "INCONCLUSIVE")

    def test_temporal_inconclusive_time_col_and_sequential(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            small = p / "small.csv"
            small.write_text("x,y\n1,0\n2,1\n3,0\n", encoding="utf-8")
            t_small = run_json(AUDIT, "temporal", "--csv", str(small), "--target", "y")
            self.assertEqual(t_small["verdict"], "INCONCLUSIVE")

            rng = random.Random(42)
            dated = p / "dated.csv"
            with open(dated, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["event_date", "x", "y"])
                for _ in range(60):
                    day = rng.randint(1, 28)
                    w.writerow([f"2026-01-{day:02d}", round(rng.uniform(0, 100), 3), rng.randint(0, 1)])
            t_date = run_json(AUDIT, "temporal", "--csv", str(dated), "--target", "y")
            self.assertEqual(t_date["verdict"], "WARN_TIME_COLUMN")

            seq = p / "seq.csv"
            with open(seq, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["clean", "y"])
                for i in range(60):
                    w.writerow([i % 5, "regime_A" if i < 30 else "regime_B"])
            t_seq = run_json(AUDIT, "temporal", "--csv", str(seq), "--target", "y")
            self.assertEqual(t_seq["verdict"], "WARN_SEQUENTIAL")

    def test_calibration_bounds_significance_hln_and_suite_negative_mean(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            y_file = p / "y.txt"
            bad_p = p / "bad_p.txt"
            y_file.write_text("\n".join(["0", "1", "0", "1"]), encoding="utf-8")
            bad_p.write_text("\n".join(["-2.1", "3.4", "-0.5", "1.8"]), encoding="utf-8")
            bad_cal = run_py(AUDIT, "calibration", "--y-true", str(y_file), "--y-prob", str(bad_p), check=False)
            self.assertNotEqual(bad_cal.returncode, 0)

            good_p = p / "good_p.txt"
            y_file.write_text("\n".join(["0"] * 20 + ["1"] * 20), encoding="utf-8")
            good_p.write_text("\n".join(["0.1"] * 20 + ["0.9"] * 20), encoding="utf-8")
            cal = run_json(AUDIT, "calibration", "--y-true", str(y_file), "--y-prob", str(good_p))
            self.assertAlmostEqual(cal["roc_auc"], 1.0, places=4)

            base_l = p / "base.txt"
            cand_l = p / "cand.txt"
            base_l.write_text("\n".join(["0.50", "0.48", "0.52", "0.49", "0.51", "0.53", "0.47", "0.50"] * 4), encoding="utf-8")
            cand_l.write_text("\n".join(["0.30", "0.31", "0.29", "0.32", "0.30", "0.31", "0.28", "0.30"] * 4), encoding="utf-8")
            sig = run_json(AUDIT, "significance", "--base", str(base_l), "--cand", str(cand_l), "--hac-lag", "2")
            self.assertEqual(sig["verdict"], "SIGNIFICANT_WIN")
            self.assertEqual(sig["df"], 31)

            bad_suite = run_json(AUDIT, "suite-check", "--deltas", "0.01,0.01,0.01,0.01,0.01,0.01,0.01,0.01,-1.0")
            self.assertEqual(bad_suite["verdict"], "QUALIFY_CLAIM")
            self.assertTrue(any("MEAN_GAIN_NONPOSITIVE" in fl for fl in bad_suite["flags"]))
            self.assertTrue(any("CATASTROPHIC_LOSS" in fl for fl in bad_suite["flags"]))


class TestAnyModalityAudits(unittest.TestCase):
    def test_near_dup_finds_exact_and_near_copies_in_jsonl_and_dirs(self):
        rng = random.Random(3)
        words = ["cube", "red", "bevel", "wheel", "roof", "door", "metal", "glow", "scale", "rotate"]

        def item():
            return " ".join(f"{rng.choice(words)}{rng.randint(0, 40)}" for _ in range(60))

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            tr = [{"id": f"t{i}", "code": item()} for i in range(300)]
            va = [{"id": f"v{i}", "code": item()} for i in range(100)]
            (p / "clean_val.jsonl").write_text("\n".join(json.dumps(r) for r in va), encoding="utf-8")
            (p / "train.jsonl").write_text("\n".join(json.dumps(r) for r in tr), encoding="utf-8")
            clean = run_json(AUDIT, "near-dup", "--train", str(p / "train.jsonl"), "--val", str(p / "clean_val.jsonl"), "--field", "code")
            self.assertEqual(clean["verdict"], "PASS")

            va[0]["code"] = "  " + tr[5]["code"].upper()  # same after normalisation
            va[1]["code"] = tr[8]["code"][:-12] + " renamed"  # near copy
            (p / "val.jsonl").write_text("\n".join(json.dumps(r) for r in va), encoding="utf-8")
            log = str(p / "audits.jsonl")
            r = run_py(AUDIT, "near-dup", "--train", str(p / "train.jsonl"), "--val", str(p / "val.jsonl"), "--field", "code", "--strict", "--audit-log", log, check=False)
            out = json.loads(r.stdout)
            self.assertEqual((out["exact_overlap"], out["near_overlap"], out["verdict"]), (1, 1, "KILL"))
            self.assertEqual(r.returncode, 2)
            self.assertIn("audit_id", out)

            for split, rows in (("dtr", tr[:20]), ("dva", [tr[3]])):
                (p / split).mkdir()
                for r_ in rows:
                    (p / split / f"{r_['id']}.txt").write_text(r_["code"], encoding="utf-8")
            d = run_json(AUDIT, "near-dup", "--train", str(p / "dtr"), "--val", str(p / "dva"))
            self.assertEqual(d["exact_overlap"], 1)

            # Paraphrases slip past near-dup, so whole categories are held out and checked with groups on JSONL.
            jsonl = lambda cats: "\n".join(json.dumps({"prompt": f"p{i}", "category": c}) for i, c in enumerate(cats))
            (p / "cat_tr.jsonl").write_text(jsonl(["truck", "tree", "house"]), encoding="utf-8")
            (p / "cat_va.jsonl").write_text(jsonl(["boat", "truck"]), encoding="utf-8")
            g = run_json(AUDIT, "groups", "--train", str(p / "cat_tr.jsonl"), "--val", str(p / "cat_va.jsonl"), "--group-col", "category")
            self.assertEqual((g["overlap_groups"], g["verdict"]), (1, "KILL"))

    def test_judge_agreement_scores_labels_ceiling_and_ledger_block(self):
        rng = random.Random(7)
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            human = [rng.randint(1, 5) for _ in range(60)]
            write = lambda name, xs: (p / name).write_text("\n".join(map(str, xs)), encoding="utf-8")
            write("human.txt", human)
            write("human2.txt", [min(5, max(1, h + rng.choice([-1, 0, 0, 1]))) for h in human])
            write("good.txt", [h + rng.gauss(0, 0.6) for h in human])
            write("bad.txt", [rng.random() * 5 for _ in human])
            write("labels_h.txt", ["A" if h > 2 else "B" for h in human])
            write("labels_j.txt", ["A" if h > 2 else "B" for h in human])
            write("few.txt", human[:10])
            write("few_h.txt", human[:10])

            run = lambda j, h, *x: run_json(AUDIT, "judge-agreement", "--judge", str(p / j), "--human", str(p / h), *x)
            good = run("good.txt", "human.txt", "--human2", str(p / "human2.txt"))
            self.assertEqual((good["statistic"], good["verdict"]), ("spearman", "PASS"))
            self.assertIn("human_vs_human", good)
            self.assertEqual(run("bad.txt", "human.txt")["verdict"], "KILL")
            labels = run("labels_j.txt", "labels_h.txt")
            self.assertEqual((labels["statistic"], labels["judge_vs_human"], labels["verdict"]), ("cohen_kappa", 1.0, "PASS"))
            self.assertEqual(run("few.txt", "few_h.txt")["verdict"], "INCONCLUSIVE")

            # A failing judge blocks a champion even after a clean leak check.
            log = str(p / "audits.jsonl")
            (p / "tr.txt").write_text("alpha beta\ngamma delta\n", encoding="utf-8")
            (p / "va.txt").write_text("epsilon zeta\n", encoding="utf-8")
            run_py(AUDIT, "near-dup", "--train", str(p / "tr.txt"), "--val", str(p / "va.txt"), "--audit-log", log)
            run_py(AUDIT, "judge-agreement", "--judge", str(p / "bad.txt"), "--human", str(p / "human.txt"), "--audit-log", log)
            tsv = str(p / "e.tsv")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "win_rate", "--goal", "max")
            r = run_py(LEDGER, "log", "--file", tsv, "--exp", "e1", "--metric-val", "0.6", "--scale", "full", "--n-seeds", "3", "--wall-s", "1", "--hypothesis", "lora r16", "--audit-log", log)
            self.assertIn("AUDIT_KILL_PRESENT", r.stdout)
            run_py(AUDIT, "judge-agreement", "--judge", str(p / "good.txt"), "--human", str(p / "human.txt"), "--audit-log", log)
            r2 = run_py(LEDGER, "log", "--file", tsv, "--exp", "e2", "--metric-val", "0.6", "--scale", "full", "--n-seeds", "3", "--wall-s", "1", "--hypothesis", "lora r16", "--audit-log", log)
            self.assertNotIn("AUDIT_KILL_PRESENT", r2.stdout)
