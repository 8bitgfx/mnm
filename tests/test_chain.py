"""chain.py: the hash chain that shows when a record was edited."""
import subprocess
import sys

from helpers import AUDIT, LEDGER, SCRIPTS_DIR, ProjectTestCase

import chain


class TestHashChain(ProjectTestCase):
    def test_hash_chain_detects_edited_receipts(self):
        log = self.state / "audits.jsonl"
        (self.proj / "tr.txt").write_text("alpha beta\n", encoding="utf-8")
        (self.proj / "va.txt").write_text("gamma delta\n", encoding="utf-8")
        self.py(AUDIT, "near-dup", "--train", "tr.txt", "--val", "va.txt", "--audit-log", str(log))
        self.py(AUDIT, "near-dup", "--train", "tr.txt", "--val", "va.txt", "--audit-log", str(log))
        tsv = str(self.proj / "e.tsv")
        self.py(LEDGER, "init", "--file", tsv, "--metric", "m", "--goal", "max")
        r = self.py(LEDGER, "log", "--file", tsv, "--exp", "e1", "--metric-val", "0.5", "--scale", "full", "--n-seeds", "3",
                    "--wall-s", "1", "--hypothesis", "h", "--audit-log", str(log))
        self.assertNotIn("AUDIT_KILL_PRESENT", r.stdout)
        lines = log.read_text(encoding="utf-8").splitlines()
        lines[0] = lines[0].replace('"PASS"', '"PASS" ')
        log.write_text("\n".join(lines) + "\n", encoding="utf-8")
        r2 = self.py(LEDGER, "log", "--file", tsv, "--exp", "e2", "--metric-val", "0.6", "--scale", "full", "--n-seeds", "3",
                     "--wall-s", "1", "--hypothesis", "h", "--audit-log", str(log))
        self.assertIn("AUDIT_KILL_PRESENT", r2.stdout)

    def test_parallel_writers_keep_the_hash_chain(self):
        log = self.state / "memory.jsonl"
        code = "import sys; sys.path.insert(0, sys.argv[1]); import chain\nfor i in range(40): chain.append(sys.argv[2], [{'id': i}])"
        ps = [subprocess.Popen([sys.executable, "-c", code, str(SCRIPTS_DIR), str(log)]) for _ in range(4)]
        self.assertEqual([p.wait() for p in ps], [0] * 4)
        self.assertEqual(len(log.read_text(encoding="utf-8").splitlines()), 160)
        self.assertEqual(chain.verify(log), (True, None))
