import csv
import json
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "skills" / "mnm" / "scripts"
LEDGER = SCRIPTS_DIR / "ledger.py"
AUDIT = SCRIPTS_DIR / "audit.py"
CHAT = SCRIPTS_DIR / "chat.py"
SERVER = SCRIPTS_DIR / "chat_server.py"


def run_py(script: Path, *args: str, check: bool = True):
    return subprocess.run(
        [sys.executable, str(script), *args],
        capture_output=True,
        text=True,
        check=check,
    )


class TestLedger(unittest.TestCase):
    def test_init_log_alarms_and_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            tsv = str(Path(tmp) / "experiments.tsv")
            r = run_py(
                LEDGER,
                "init",
                "--file",
                tsv,
                "--metric",
                "val_logloss",
                "--goal",
                "min",
                "--budget-s",
                "5.0",
                "--min-delta",
                "0.005",
                "--dummy-val",
                "0.693",
                "--max-gap",
                "0.05",
                "--split-type",
                "chronological",
            )
            self.assertIn("Initialized MnM ledger", r.stdout)

            # Baseline
            r1 = run_py(
                LEDGER,
                "log",
                "--file",
                tsv,
                "--exp",
                "exp01",
                "--metric-val",
                "0.3000",
                "--train-val",
                "0.2800",
                "--n-seeds",
                "3",
                "--scale",
                "full",
                "--wall-s",
                "1.5",
                "--secondary",
                "roc=0.910",
                "--leak-checked",
                "--hypothesis",
                "4-fold LGBM baseline",
            )
            self.assertIn("[BASELINE]", r1.stdout)
            self.assertIn("KAREN: OK", r1.stdout)

            # Overfit + slow + unaudited + single-seed + zero-wall cheat alarms
            r2 = run_py(
                LEDGER,
                "log",
                "--file",
                tsv,
                "--exp",
                "exp02",
                "--metric-val",
                "0.2500",
                "--train-val",
                "0.1200",
                "--n-seeds",
                "1",
                "--scale",
                "full",
                "--wall-s",
                "0.0",
                "--p-value",
                "0.12",
                "--hypothesis",
                "Leaky overfit blend",
            )
            self.assertIn("[KEEP]", r2.stdout)
            self.assertIn("ZERO_WALL_CHEAT", r2.stdout)
            self.assertIn("OVERFIT_GAP", r2.stdout)
            self.assertIn("SINGLE_SEED_FULL", r2.stdout)
            self.assertIn("UNAUDITED_FULL", r2.stdout)
            self.assertIn("NOT_SIGNIFICANT", r2.stdout)

            # Noise revert + stall alarm
            run_py(
                LEDGER,
                "log",
                "--file",
                tsv,
                "--exp",
                "exp03",
                "--metric-val",
                "0.2490",
                "--wall-s",
                "1.0",
                "--hypothesis",
                "Tiny tweak 1",
            )
            r4 = run_py(
                LEDGER,
                "log",
                "--file",
                tsv,
                "--exp",
                "exp04",
                "--metric-val",
                "0.2510",
                "--wall-s",
                "1.0",
                "--hypothesis",
                "Regression 2",
            )
            self.assertIn("STALL(2_NON_KEEP_RUNS)", r4.stdout)

            rep = run_py(LEDGER, "report", "--file", tsv)
            self.assertIn("### MnM ML Ledger", rep.stdout)
            self.assertIn("chronological", rep.stdout)


class TestAudit(unittest.TestCase):
    def test_duplicates_leak_temporal_calibration_significance_and_suite(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            # Duplicates check
            tr = p / "train.csv"
            va = p / "val.csv"
            with open(tr, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["x1", "x2", "y"])
                w.writerows([[1, 2, 0], [3, 4, 1], [5, 6, 0]])
            with open(va, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["x1", "x2", "y"])
                w.writerows([[1, 2, 0], [9, 9, 1]])
            dup = json.loads(run_py(AUDIT, "duplicates", "--train", str(tr), "--val", str(va)).stdout)
            self.assertEqual(dup["exact_overlap_rows"], 1)
            self.assertEqual(dup["verdict"], "KILL")

            # Leak scan + temporal check
            seq = p / "seq.csv"
            with open(seq, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["clean", "leak", "y"])
                for i in range(60):
                    y = 0 if i < 30 else 1
                    w.writerow([i % 5, y * 10 + 0.01 * (i % 3), y])
            leak = json.loads(run_py(AUDIT, "leak-scan", "--csv", str(seq), "--target", "y").stdout)
            self.assertEqual(leak["verdict"], "KILL")
            self.assertEqual(leak["flagged"][0]["feature"], "leak")

            temp = json.loads(run_py(AUDIT, "temporal", "--csv", str(seq), "--target", "y").stdout)
            self.assertEqual(temp["verdict"], "WARN_SEQUENTIAL")
            self.assertEqual(temp["recommended_split"], "chronological_with_embargo_gap")

            # Calibration + paired Diebold-Mariano significance
            y_file = p / "y.txt"
            p_file = p / "p.txt"
            y_file.write_text("\n".join(["0"] * 20 + ["1"] * 20), encoding="utf-8")
            p_file.write_text("\n".join(["0.1"] * 20 + ["0.9"] * 20), encoding="utf-8")
            cal = json.loads(run_py(AUDIT, "calibration", "--y-true", str(y_file), "--y-prob", str(p_file)).stdout)
            self.assertAlmostEqual(cal["roc_auc"], 1.0, places=4)
            self.assertLess(cal["logloss"], 0.12)

            base_l = p / "base.txt"
            cand_l = p / "cand.txt"
            base_l.write_text("\n".join(["0.50", "0.48", "0.52", "0.49", "0.51", "0.53", "0.47", "0.50"] * 5), encoding="utf-8")
            cand_l.write_text("\n".join(["0.30", "0.31", "0.29", "0.32", "0.30", "0.31", "0.28", "0.30"] * 5), encoding="utf-8")
            sig = json.loads(run_py(AUDIT, "significance", "--base", str(base_l), "--cand", str(cand_l), "--hac-lag", "2").stdout)
            self.assertEqual(sig["verdict"], "SIGNIFICANT_WIN")

            # Suite check: regime-specific 3/8 wins should flag QUALIFY_CLAIM
            suite = json.loads(
                run_py(AUDIT, "suite-check", "--deltas", "0.015,0.016,0.012,0,0,0,0,0").stdout
            )
            self.assertEqual(suite["wins"], 3)
            self.assertEqual(suite["verdict"], "QUALIFY_CLAIM")


class TestKarenAutoPost(unittest.TestCase):
    def test_alarms_post_to_chat_with_next_step(self):
        with tempfile.TemporaryDirectory() as tmp:
            tsv = str(Path(tmp) / "e.tsv")
            chat_dir = str(Path(tmp) / ".mnm")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "ll", "--goal", "min")
            base = ["log", "--file", tsv, "--wall-s", "1", "--chat-dir", chat_dir]
            run_py(LEDGER, *base, "--exp", "e0", "--metric-val", "0.5", "--secondary", "roc=0.90", "--hypothesis", "base")
            self.assertFalse((Path(chat_dir) / "messages.jsonl").exists(), "clean runs must not post")
            r = run_py(LEDGER, *base, "--exp", "e1", "--metric-val", "0.45", "--secondary", "roc=0.89",
                       "--scale", "mid", "--hypothesis", "shrinkage")
            self.assertIn("CALIBRATION_ONLY", r.stdout)
            msgs = [json.loads(l) for l in (Path(chat_dir) / "messages.jsonl").read_text(encoding="utf-8").splitlines()]
            self.assertEqual(len(msgs), 1)
            self.assertEqual(msgs[0]["who"], "karen")
            self.assertEqual(msgs[0]["exp_id"], "e1")
            self.assertIn("Platt", msgs[0]["text"])


class TestChatServer(unittest.TestCase):
    def test_live_server_post_and_user_inbox(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = Path(tmp) / ".mnm"
            state_dir.mkdir(parents=True)
            (state_dir / "meta.json").write_text(json.dumps({"title": "MnM Test"}), encoding="utf-8")
            proc = subprocess.Popen(
                [sys.executable, str(SERVER), "--dir", str(state_dir), "--port", "18765"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            try:
                sfile = state_dir / "server.json"
                deadline = time.time() + 5.0
                while time.time() < deadline and not sfile.exists():
                    time.sleep(0.1)
                self.assertTrue(sfile.exists(), "server.json was not created")
                info = json.loads(sfile.read_text(encoding="utf-8"))
                url = info["url"]

                # Agent telemetry update
                run_py(
                    CHAT,
                    "agent",
                    "--dir",
                    str(state_dir),
                    "--who",
                    "socrates",
                    "--model",
                    "Frontier Reasoning",
                    "--provider",
                    "Council",
                    "--status",
                    "auditing",
                    "--task",
                    "Auditing ROC vs Platt calibration",
                    "--tokens",
                    "18420",
                )

                # Multi-bubble post with evidence metadata
                msg_id = run_py(
                    CHAT,
                    "post",
                    "--dir",
                    str(state_dir),
                    "--who",
                    "socrates",
                    "--exp",
                    "exp01",
                    "--evidence",
                    "Calibration Brier dropped 0.041 -> 0.036 while ROC stayed flat",
                    "--artifact",
                    "reports/exp01_cal.json",
                    "--text",
                    "Did ROC improve? || Or just calibration?",
                ).stdout.strip()

                # User replies via HTTP with reply_to and @mention
                req = urllib.request.Request(
                    url + "/api/user-message",
                    data=json.dumps({
                        "text": "@gordon-ramsay Run chronological split",
                        "reply_to": msg_id,
                    }).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=3.0) as resp:
                    self.assertEqual(resp.status, 200)

                with urllib.request.urlopen(url + "/api/state", timeout=3.0) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(data["title"], "MnM Test")
                self.assertEqual(len(data["messages"]), 3)
                self.assertNotIn("reactions", data["messages"][1])
                self.assertEqual(data["messages"][1]["exp_id"], "exp01")
                self.assertEqual(data["messages"][1]["artifact"], "reports/exp01_cal.json")
                self.assertEqual(data["messages"][2]["reply_to"], msg_id)
                self.assertIn("gordon-ramsay", data["messages"][2]["mentions"])
                self.assertEqual(data["agents"]["socrates"]["tokens"], 18420)
                self.assertEqual(data["agents"]["socrates"]["status"], "auditing")

                inbox = run_py(CHAT, "inbox", "--dir", str(state_dir)).stdout
                self.assertIn("Run chronological split", inbox)

                # HTML page & all 5 PNG avatar routes serve 200 (Einstein is gone)
                with urllib.request.urlopen(url + "/", timeout=3.0) as resp:
                    html = resp.read().decode("utf-8")
                    self.assertIn("MnM — Make No Mistake", html)
                for member in ("zuck", "euler", "gordon-ramsay", "socrates", "karen"):
                    with urllib.request.urlopen(f"{url}/avatars/{member}.png", timeout=3.0) as resp:
                        self.assertEqual(resp.status, 200)
                        self.assertEqual(resp.headers.get("Content-Type"), "image/png")
                        self.assertGreater(len(resp.read()), 1000)

                run_py(CHAT, "stop", "--dir", str(state_dir))
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=3.0)
                except subprocess.TimeoutExpired:
                    proc.kill()
                if proc.stdout:
                    proc.stdout.close()
                if proc.stderr:
                    proc.stderr.close()


if __name__ == "__main__":
    unittest.main()
