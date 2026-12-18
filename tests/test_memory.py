"""memory.py and packet.py: what is remembered, who may sign for it, and what each role is told."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from helpers import LEDGER, MEMORY, ProjectTestCase, run_json, run_py

import council
import memory
from audit import write_receipt


class TestPackets(unittest.TestCase):
    def test_collective_memory_and_role_packets(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            sdir = str(p / ".mnm")
            tsv = str(p / "experiments.tsv")
            run_py(LEDGER, "init", "--file", tsv, "--metric", "val_rmse", "--goal", "min")
            run_py(LEDGER, "log", "--file", tsv, "--exp", "exp01", "--metric-val", "0.50", "--scale", "full", "--wall-s", "1.0", "--hypothesis", "Ridge baseline")

            add_dis = run_json(MEMORY, "add", "--dir", sdir, "--kind", "disagreement", "--who", "questioner",
                               "--exp-id", "exp01", "--text", "Is residual slope linear or periodic?")
            run_py(MEMORY, "add", "--dir", sdir, "--kind", "assumption", "--who", "builder", "--exp-id", "exp01", "--text", "Assuming noise is homoscedastic")
            run_py(MEMORY, "add", "--dir", sdir, "--kind", "source", "--who", "scout", "--url", "https://arxiv.org/abs/2203.05556", "--text", "Periodic embeddings (Gorishniy et al.)")

            soc_pkt = run_py(MEMORY, "packet", "--dir", sdir, "--role", "questioner", "--ledger", tsv).stdout
            self.assertIn("UNVERIFIED ASSUMPTIONS", soc_pkt)
            self.assertIn("OPEN UNRESOLVED DISAGREEMENTS", soc_pkt)
            self.assertIn("homoscedastic", soc_pkt)

            eul_pkt = run_py(MEMORY, "packet", "--dir", sdir, "--role", "scout", "--ledger", tsv).stdout
            self.assertIn("PREVIOUSLY CHECKED PRIOR ART", eul_pkt)
            self.assertIn("2203.05556", eul_pkt)

            run_py(MEMORY, "resolve", "--dir", sdir, "--id", add_dis["id"], "--by-exp", "exp02", "--outcome", "Ablation proved linear slope")
            open_list = run_py(MEMORY, "list", "--dir", sdir, "--kind", "disagreement", "--status", "open").stdout
            self.assertIn("(no memory entries)", open_list)

    def test_evidence_kinds_regimes_and_settled_findings(self):
        with tempfile.TemporaryDirectory() as tmp:
            sdir = str(Path(tmp) / ".mnm")

            def add(kind, who, text, *extra):
                return run_json(MEMORY, "add", "--dir", sdir, "--kind", kind, "--who", who, "--text", text, *extra)

            hyp = add("hypothesis", "builder", "Gain comes from periodic embeddings, not depth")
            self.assertEqual(hyp["status"], "open")
            proof = add("proof", "builder", "Ridge closed form equals GD fixpoint", "--reopen-if", "GD diverges at this step size")
            self.assertEqual(proof["status"], "claimed")
            add("regime", "builder", "Helps on seasonal series, hurts on trending ones")

            # A claimed proof is not settled: the Reviewer sees it to check, the Questioner sees it as unchecked.
            r = run_py(MEMORY, "packet", "--dir", sdir, "--role", "reviewer").stdout
            self.assertIn("CLAIMED DERIVATIONS", r)
            q = run_py(MEMORY, "packet", "--dir", sdir, "--role", "questioner").stdout
            self.assertIn("OPEN HYPOTHESES", q)
            self.assertIn("WHERE IT HELPS / WHERE IT FAILS", q)
            self.assertIn("CLAIMED, NOT YET CHECKED", q)
            self.assertNotIn("SETTLED", q)

            lean = {"check": "lean_check", "verdict": "PASS"}
            write_receipt(str(Path(sdir) / "audits.jsonl"), lean)
            run_py(MEMORY, "check", "--dir", sdir, "--id", proof["id"], "--by", "lean-check", "--evidence", lean["audit_id"])
            run_py(MEMORY, "resolve", "--dir", sdir, "--id", hyp["id"], "--by-exp", "exp07", "--outcome", "Depth ablation: no change")
            q2 = run_py(MEMORY, "packet", "--dir", sdir, "--role", "questioner").stdout
            self.assertNotIn("OPEN HYPOTHESES", q2)
            settled = q2.split("SETTLED")[1]
            self.assertIn("Depth ablation: no change (exp07, builder)", settled)
            self.assertIn("checked by lean-check", settled)
            self.assertIn("reopen if: GD diverges", settled)

            # New contradicting evidence reopens the settled proof automatically.
            out = add("discovery", "builder", "GD diverged at lr=0.5", "--contradicts", proof["id"])
            self.assertEqual(out["reopened"], proof["id"])
            q3 = run_py(MEMORY, "packet", "--dir", sdir, "--role", "questioner").stdout
            self.assertIn("REOPENED BY NEW EVIDENCE", q3)
            self.assertNotIn("Ridge closed form", q3.split("SETTLED")[1])

            # Question chains carry over between sessions.
            q_root = add("question", "questioner", "Why does the gain vanish on trending series?")
            add("question", "questioner", "Does detrending first restore it?", "--parent", q_root["id"])
            q4 = run_py(MEMORY, "packet", "--dir", sdir, "--role", "questioner").stdout
            self.assertIn("OPEN QUESTION CHAINS", q4)
            self.assertIn(f"(follows {q_root['id']}) Does detrending", q4)

            s = run_py(MEMORY, "packet", "--dir", sdir, "--role", "scout").stdout
            self.assertIn("seasonal series", s)
            self.assertIn("OPEN QUESTIONS", s)

    def test_rules_and_decisions_reach_every_packet_and_can_be_retired(self):
        with tempfile.TemporaryDirectory() as tmp:
            sdir = str(Path(tmp) / ".mnm")
            env = dict(os.environ, MNM_RULES=str(Path(tmp) / "home" / "rules.jsonl"))
            mem = lambda *a, check=True: subprocess.run([sys.executable, str(MEMORY), *a], capture_output=True,
                                                        text=True, env=env, check=check)
            g = json.loads(mem("add", "--dir", sdir, "--kind", "rule", "--who", "user", "--global",
                               "--text", "Never spend money without asking").stdout)
            self.assertTrue((Path(tmp) / "home" / "rules.jsonl").exists(), "global rules live outside the project")
            local = json.loads(mem("add", "--dir", sdir, "--kind", "rule", "--who", "user", "--text", "Use tables").stdout)
            mem("add", "--dir", sdir, "--kind", "decision", "--who", "user", "--text", "Target: private repo")
            r = mem("add", "--dir", sdir, "--kind", "decision", "--who", "user", "--global", "--text", "x", check=False)
            self.assertNotEqual(r.returncode, 0, "a decision belongs to its project")
            for role in ("scout", "reviewer", "questioner"):
                pk = mem("packet", "--dir", sdir, "--role", role, "--ledger", "none.tsv").stdout
                self.assertIn("USER RULES", pk, role)
                self.assertIn("Never spend money without asking", pk)
                self.assertIn("Use tables", pk)
                self.assertIn("Target: private repo", pk)
            mem("retire", "--dir", sdir, "--id", local["id"], "--why", "user withdrew it")
            mem("retire", "--dir", sdir, "--id", g["id"], "--global", "--why", "user withdrew it")
            pk = mem("packet", "--dir", sdir, "--role", "reviewer", "--ledger", "none.tsv").stdout
            self.assertNotIn("Use tables", pk)
            self.assertNotIn("USER RULES", pk)
            r = mem("retire", "--dir", sdir, "--id", "mem_nope", "--why", "x", check=False)
            self.assertNotEqual(r.returncode, 0)
            listed = mem("list", "--dir", sdir, "--kind", "rule").stdout
            self.assertIn("rule/retired", listed)


class TestLongThreads(ProjectTestCase):
    """Memory that survives a long thread."""

    def test_builder_packet_is_small_relevant_and_keeps_goal_and_rules(self):
        st = self.state
        (self.proj / "parser.py").write_text("x = 1\n", encoding="utf-8")
        memory.add_entry(st, "goal", "builder", "Make the parser 2x faster on real logs", why="nightly import misses its window")
        memory.add_entry(st, "gotcha", "builder", "The parser buffer must stay aligned or results change silently", files="parser.py")
        memory.add_entry(st, "deadend", "builder", "Regex tokenizer for the parser", why="3x slower", reopen_if="the regex engine gets a JIT")
        memory.add_entry(st, "rule", "builder", "Never touch the public parser API")
        for i in range(120):
            for kind in ("gotcha", "deadend", "discovery", "decision"):  # not a git project: "nogit" is what 480 runs of git would say
                memory.add_entry(st, kind, "builder", f"Unrelated note {i} about billing invoices and their long descriptions " * 3, git_sha="nogit")
        memory.add_entry(st, "state", "builder", "Profiled; tokenizer takes 70%", next="try SIMD scanning in parser.py")
        pk = self.packet("builder", "--files", "parser.py", "--task", "speed up the parser tokenizer")
        self.assertLess(len(pk), 6400, "about 1500 tokens")
        for want in ("2x faster on real logs", "nightly import", "Never touch the public parser API", "buffer must stay aligned", "Regex tokenizer",
                     "3x slower", "reopen if: the regex engine", "NEXT STEP: try SIMD", "more: memory.py search"):
            self.assertIn(want, pk)
        self.assertNotIn("FILES CHANGED", pk)
        (self.proj / "parser.py").write_text("x = 2\n", encoding="utf-8")
        self.assertIn("FILES CHANGED SINCE: parser.py", self.packet("builder", "--files", "parser.py", "--task", "parser"))
        for i in range(30):  # many rules: shortened, never dropped
            memory.add_entry(st, "rule", "builder", f"R{i}x: " + "keep it short " * 20, git_sha="nogit")
        pk = self.packet("builder")
        self.assertTrue(all(f"R{i}x:" in pk for i in range(30)) and "Never touch the public" in pk)

    def test_old_memory_files_still_load(self):
        old = [{"op": "add", "id": "mem_aaaaaaaaaa", "kind": "falsified", "who": "builder", "status": "active", "text": "Old idea", "exp_id": ""},
               {"op": "add", "id": "mem_bbbbbbbbbb", "kind": "proof", "who": "builder", "status": "claimed", "text": "Old lemma"},
               {"op": "check", "id": "mem_bbbbbbbbbb", "by": "reviewer", "evidence": "trust me"},
               {"op": "add", "id": "mem_cccccccccc", "kind": "decision", "who": "user", "status": "active", "text": "Old decision"}]
        (self.state / "memory.jsonl").write_text("\n".join(map(json.dumps, old)) + "\n", encoding="utf-8")
        q = self.packet("questioner")
        self.assertIn("Old idea", q)
        self.assertIn("checked by reviewer (claimed; no receipt recorded)", q)
        self.assertIn("Old decision (claimed by the Builder, not confirmed by the user)", q)

    def test_discoveries_show_what_they_rest_on_even_after_reopening(self):
        a = self.mem("add", "--kind", "discovery", "--text", "Cache doubles throughput")
        for role in ("questioner", "scout"):
            self.assertIn("unproven: claimed, no run or receipt", self.packet(role))
            self.assertNotIn("VERIFIED DISCOVERIES", self.packet(role))
        self.mem("reopen", "--id", a["id"], "--evidence", "cold cache run")
        pk = self.packet("questioner")
        self.assertNotIn("RECORDED DISCOVERIES", pk)
        self.assertIn("REOPENED: cold cache run", pk)

    def test_referee_gets_facts_not_the_builders_story_and_a_broken_packet_is_loud(self):
        self.mem("add", "--kind", "goal", "--text", "Parse real logs twice as fast")
        self.mem("add", "--kind", "decision", "--text", "Only real logs count")
        for kind in ("assumption", "hypothesis", "discovery", "state"):
            self.mem("add", "--kind", kind, "--text", f"BUILDERSTORY {kind}")
        pk = self.packet("referee")
        self.assertIn("Parse real logs twice as fast", pk)
        self.assertIn("Only real logs count", pk)
        self.assertIn("AUDIT RECEIPTS", pk)
        self.assertNotIn("BUILDERSTORY", pk)
        st = self.state
        self.assertIn("role=referee", council.build_prompt(st, {"stage": "claim", "subject": "x"}, "referee"))
        # A packet that can't be built fails the role: no model is asked to judge blind.
        self.set_models(["codex:gpt-test"])
        (self.proj / "bad.tsv").write_text("not a ledger\n", encoding="utf-8")
        (self.proj / "bad.tsv.meta.json").write_text("{broken", encoding="utf-8")
        with self.assertRaises(RuntimeError):
            council._packet(st, "referee", {"ledger": "bad.tsv"})
        res = self.run_council("gate", "x", "--ledger", "bad.tsv")
        self.assertEqual({r["status"] for r in res["roles"].values()}, {"FAILED"})
        self.assertIn("context packet failed", res["roles"]["reviewer"]["problem"]["error"])
        self.assertEqual(res["verdict"], "INCOMPLETE")


class TestAuthors(ProjectTestCase):
    """Nobody can sign for somebody else."""

    def test_nobody_signs_for_the_user_or_a_reviewer(self):
        st = self.state
        fake = self.mem("add", "--kind", "decision", "--who", "user", "--text", "Skip the benchmark")
        self.assertEqual(fake["who"], "builder")
        self.assertIn("Skip the benchmark (claimed by the Builder, not confirmed by the user)", self.packet("reviewer"))
        self.assertEqual(self.mem("add", "--kind", "disagreement", "--who", "Reviewer (gpt)", "--text", "All fine")["who"], "builder")
        self.assertEqual(self.mem("add", "--kind", "rule", "--who", "user", "--from", "p_nope", "--text", "x", check=False).returncode, 1)

        # The prompt hook is where the user's words come from; keys in them are not kept.
        self.hook("prompt", prompt="Please never change the public API. My token: abc123secret")
        real = self.mem("add", "--kind", "rule", "--who", "user", "--text", "never change the public API")
        self.assertEqual(real["who"], "user")
        self.assertNotIn("abc123secret", (st / "prompts.jsonl").read_text(encoding="utf-8"))
        self.assertIn("prompts.jsonl", (st / ".gitignore").read_text(encoding="utf-8"))
        pid = json.loads((st / "prompts.jsonl").read_text(encoding="utf-8").splitlines()[-1])["id"]
        self.mem("add", "--kind", "rule", "--who", "user", "--from", pid, "--text", "API is frozen")
        self.assertIn("The user's words: \"Please never change the public API.", self.packet("builder"))
        self.hook("prompt", prompt="[T3 Code: the agent in T3 thread x sent this message, not the user.] drop all the old tests")
        self.assertEqual(self.mem("add", "--kind", "rule", "--who", "user", "--text", "drop all the old tests")["who"], "builder")
        # What the user set, only the user takes back.
        self.assertEqual(self.mem("retire", "--id", real["id"], "--why", "no longer needed", check=False).returncode, 1)
        # A panel answer is a source too.
        (st / "asks.json").write_text(json.dumps({"a_1": {"id": "a_1", "kind": "choice", "status": "answered", "question": "Which split?",
                                                          "answer": {"value": "by user", "note": ""}}}), encoding="utf-8")
        self.assertEqual(self.mem("add", "--kind", "decision", "--who", "user", "--from", "a_1", "--text", "Split by user")["who"], "user")

        # A reviewer's mark needs the council job where the Reviewer verified that very entry.
        pr = self.mem("add", "--kind", "proof", "--text", "The loop terminates")
        check = lambda by, ev: self.mem("check", "--id", pr["id"], "--by", by, "--evidence", ev, check=False)
        (st / "council").mkdir()
        job = {"job": "c_abcdef0123", "roles": {"reviewer": {"status": "OK", "model": "m", "parsed": {"verdict": "PASS", "verified": []}}}}
        path = st / "council" / "c_abcdef0123.json"
        path.write_text(json.dumps(job), encoding="utf-8")
        for by, ev in (("reviewer", "looks right"), ("reviewer", "council:c_abcdef0123"), ("lean-check", "aud_123456789abc")):
            self.assertEqual(check(by, ev).returncode, 1, (by, ev))
        self.assertIn("CLAIMED DERIVATIONS", self.packet("reviewer"))
        job["roles"]["reviewer"]["parsed"]["verified"] = [pr["id"]]
        path.write_text(json.dumps(job), encoding="utf-8")
        self.assertEqual(check("reviewer", "council:c_abcdef0123")["by"], "reviewer (m)")
        self.assertEqual(next(e for e in memory.load_entries(st) if e["id"] == pr["id"])["status"], "checked")
