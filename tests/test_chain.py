"""chain.py: the hash chain that shows when a record was edited."""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from helpers import AUDIT, LEDGER, SCRIPTS_DIR, ProjectTestCase

import asks
import chain
import jsonl
import mnmconfig
import sessions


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


class TestFilesSeveralProcessesWrite(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def test_a_write_that_was_cut_off_costs_one_line_not_the_next_record(self):
        f = self.dir / "audits.jsonl"
        chain.append(f, [{"n": 1}])
        with open(f, "ab") as out:
            out.write(b'{"n": 2, "cut')
        chain.append(f, [{"n": 3}])
        self.assertEqual([r["n"] for r in jsonl.read(f)], [1, 3])

    def test_a_record_that_is_being_written_is_not_called_tampering(self):
        f = self.dir / "audits.jsonl"
        chain.append(f, [{"n": 1}])
        whole = f.read_bytes()
        chain.append(f, [{"n": 2}])
        second = f.read_bytes()[len(whole):]
        f.write_bytes(whole + second[:9])  # half of the next record is on disk, its writer still holds the lock
        holds = threading.Event()

        def writer():
            with jsonl.locked(f):
                holds.set()
                time.sleep(0.5)
                f.write_bytes(whole + second)
        t = threading.Thread(target=writer)
        t.start()
        holds.wait()
        self.assertEqual(chain.verify(f), (True, None))
        t.join()

    def at_once(self, code, n=8):
        head = "import sys; sys.path.insert(0, sys.argv[1]); from pathlib import Path; d, i = Path(sys.argv[2]), sys.argv[3]\n"
        procs = [subprocess.Popen([sys.executable, "-c", head + code, str(SCRIPTS_DIR), str(self.dir), str(i)], stdout=subprocess.DEVNULL) for i in range(n)]
        self.assertEqual([p.wait() for p in procs], [0] * n)

    def test_nothing_is_lost_when_chats_write_at_the_same_time(self):
        self.at_once("import sessions\nfor k in range(5): sessions.start(d, f'{i}-{k}')")
        self.assertEqual(len(sessions.all_sessions(self.dir)), 40)
        self.at_once("import asks\nfor k in range(5): asks.create(d, 'confirm', 'ok?')")
        self.assertEqual(len(asks.load(self.dir)), 40)
        self.at_once("import chat\nwho = ['scout', 'reviewer', 'questioner', 'referee'][int(i)]\n"
                     "for k in range(10):\n    sys.argv[1:] = ['agent', '--dir', str(d), '--who', who, '--tokens', str(k)]\n    chat.main()", 4)
        self.assertEqual({a["tokens"] for a in json.loads((self.dir / "agents.json").read_text(encoding="utf-8")).values()}, {9})

    def test_an_unreadable_list_is_not_replaced_by_an_empty_one(self):
        (self.dir / "sessions.json").write_text('{"list": [{"id": "s_1"', encoding="utf-8")
        with self.assertRaises(ValueError):
            sessions.start(self.dir, "new")
        self.assertIn("s_1", (self.dir / "sessions.json").read_text(encoding="utf-8"))

    def test_the_users_config_survives_notepad_and_a_typo(self):
        cfg = self.dir / "config.json"
        with mock.patch.dict(os.environ, MNM_CONFIG=str(cfg)):
            cfg.write_text('{"models": {"frontier": ["codex:x"]}}', encoding="utf-8-sig")
            self.assertTrue(mnmconfig.models_chosen(), "a byte order mark is no broken file")
            cfg.write_text('{"models": {"frontier": ["codex:x"],}}', encoding="utf-8")
            mnmconfig.save({"viewer": "off"})
            self.assertIn("codex:x", (self.dir / "config.json.broken").read_text(encoding="utf-8"))
