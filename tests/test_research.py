"""Tests for the research engine: token ledger and budget, ACH matrix, crucial experiments, VOI queue,
lazy council, rivals stage, and the cross-project files. Python 3.9+ stdlib only."""
import json
import os
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

os.environ["MNM_NO_BROWSER"] = "1"
_HOME = tempfile.mkdtemp(prefix="mnm_research_home_")
os.environ["MNM_CONFIG"] = os.path.join(_HOME, "config.json")
os.environ.pop("MNM_RULES", None)

REPO = Path(__file__).resolve().parent.parent
SCRIPTS = REPO / "skills" / "mnm" / "scripts"
FAKE = Path(__file__).resolve().parent / "fake_model.py"
sys.path.insert(0, str(SCRIPTS))
import research  # noqa: E402
import memory  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.root = Path(self.tmp.name)
        self.home = self.root / "home"
        self.home.mkdir()
        self.cfg = self.home / "config.json"
        self._old = {k: os.environ.get(k) for k in ("MNM_CONFIG", "MNM_COUNCIL_FAKE", "MNM_SESSION")}
        os.environ["MNM_CONFIG"] = str(self.cfg)
        os.environ.pop("MNM_SESSION", None)
        self.proj = self.root / "proj"
        self.st = self.proj / ".mnm"
        self.st.mkdir(parents=True)
        (self.st / "project.json").write_text("{}", encoding="utf-8")

    def tearDown(self):
        for k, v in self._old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()


class TestACH(Base):
    def test_matrix_leader_nulls_retire_and_claim_check(self):
        a = research.add_hyp(self.st, "The new feature carries real signal")
        nulls = research.add_nulls(self.st, "ml")
        self.assertEqual(len(nulls), 3)
        self.assertEqual(research.add_nulls(self.st, "ml"), [], "nulls are added once")
        self.assertEqual(len(research.claim_check(self.st)), 3, "untested nulls block a claim")
        noise, leak, bug = nulls
        research.add_evidence(self.st, "5 seeds all above baseline by > 3 std", {a: "+", noise: "-", leak: "0", bug: "0"})
        research.add_evidence(self.st, "leak-scan PASS", {leak: "-", a: "0", noise: "0", bug: "0"}, ref="aud_1")
        research.add_evidence(self.st, "metric recomputed by hand matches", {bug: "-", a: "+"})
        research.add_evidence(self.st, "everything compiles", {a: "+", noise: "+", leak: "+", bug: "+"})
        m = research.matrix(self.st)
        self.assertEqual(m["leader"], a)
        self.assertEqual(len(m["non_diagnostic"]), 1, "evidence that fits every row decides nothing")
        self.assertEqual(research.claim_check(self.st), [])
        rival = research.add_hyp(self.st, "Gain comes from the larger batch, not the feature")
        for i in range(3):
            research.add_evidence(self.st, f"batch ablation {i}", {rival: "-"})
        self.assertNotIn(rival, [r["id"] for r in research.matrix(self.st)["rows"]], "3 inconsistencies retire a row")
        with self.assertRaises(LookupError):
            research.add_evidence(self.st, "x", {"mem_nope": "+"})
        with self.assertRaises(ValueError):
            research.parse_rates("mem_a=maybe")

    def test_crucial_experiment_pick_result_and_brier(self):
        a = research.add_hyp(self.st, "Caching explains the speed-up")
        b = research.add_hyp(self.st, "The new algorithm explains the speed-up")
        research.propose(self.st, "same_both", "rerun both", 5000, {a: "faster", b: "faster"})
        research.propose(self.st, "cold_cache", "run with a cold cache", 10000, {a: "same", b: "faster"})
        research.propose(self.st, "costly_split", "full profiling", 100000, {a: "same", b: "faster"})
        picks = research.pick(self.st)
        self.assertEqual(picks[0]["exp"], "cold_cache", "the cheapest run that separates the rivals goes first")
        self.assertEqual([p for p in picks if p["exp"] == "same_both"][0]["disagreement"], 0.0)
        research.forecast(self.st, "cold_cache", "builder", "faster", 0.9)
        out = research.result(self.st, "cold_cache", "same")
        self.assertEqual(out["rated"], {a: "+", b: "-"})
        self.assertAlmostEqual(out["brier"][0]["brier"], 0.81)
        self.assertEqual(out["new_leader"], a)
        with self.assertRaises(ValueError):
            research.forecast(self.st, "cold_cache", "builder", "same", 0.5)
        cal = json.loads((self.home / "calibration.jsonl").read_text(encoding="utf-8").splitlines()[-1])
        self.assertEqual(cal["who"], "builder")
        self.assertIn("COMPETING HYPOTHESES", "\n".join(research.packet_lines(self.st, "questioner")))

    def test_contradicted_leader_is_flagged(self):
        a = research.add_hyp(self.st, "A")
        b = research.add_hyp(self.st, "B")
        research.add_evidence(self.st, "e1", {a: "+", b: "-"})
        research.propose(self.st, "x", "run x", 1000, {a: "up", b: "down"})
        self.assertEqual(research.result(self.st, "x", "down")["leader_contradicted"], a)


    def test_one_result_per_experiment_and_only_known_rows(self):
        a, b = research.add_hyp(self.st, "A"), research.add_hyp(self.st, "B")
        with self.assertRaises(LookupError):
            research.propose(self.st, "x", "run x", 1000, {a: "up", "mem_typo": "down"})
        for cost in (float("inf"), float("nan"), 0):
            with self.assertRaises(ValueError):
                research.propose(self.st, "x", "run x", cost, {a: "up", b: "down"})
        research.propose(self.st, "x", "run x", 1000, {a: "up", b: "down"})
        research.result(self.st, "x", "up")
        for again in (lambda: research.result(self.st, "x", "up"), lambda: research.predict(self.st, "x", b, "up"),
                      lambda: research.propose(self.st, "x", "run x", 1000, {a: "up", b: "down"})):
            with self.assertRaises(ValueError):
                again()
        self.assertEqual(research.matrix(self.st)["evidence"], 1)

    def test_parallel_writes_do_not_tear(self):
        import threading, chain
        ts = [threading.Thread(target=lambda i=i: [research.record_tokens(self.st, job=f"c_{i}", **{"in": 1, "out": 0}) or
                                                   research._append(self.st, {"op": "note", "n": i}) for _ in range(10)]) for i in range(6)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        self.assertEqual(research.spent(self.st), 60)
        self.assertEqual(chain.verify(self.st / "research.jsonl"), (True, None))


class TestQueueAndBudget(Base):
    def test_voi_ranking_exploration_and_calibration(self):
        q1 = memory.add_entry(self.st, "question", "builder", "Does it hold at 10x scale?")["id"]
        q2 = memory.add_entry(self.st, "question", "builder", "Which colour should the plot be?")["id"]
        q3 = memory.add_entry(self.st, "assumption", "builder", "The split is chronological")["id"]
        research.estimate(self.st, q1, 0.6, 3, 20000)
        research.estimate(self.st, q2, 0.05, 1, 2000)
        research.estimate(self.st, q3, 0.4, 2, 5000)
        order = [x["id"] for x in research.queue(self.st, n=3, rng=random.Random(1))]
        self.assertEqual(order, [q3, q1, q2])  # 1.6 vs 0.9 vs 0.25 per 10k tokens
        class Always(random.Random):
            def random(self):
                return 0.0
        explored = research.queue(self.st, n=1, rng=Always(0))
        self.assertTrue(explored[0].get("explore"), "a low-ranked item sometimes runs, so bad estimates get corrected")
        for i in range(3):
            qid = memory.add_entry(self.st, "question", "builder", f"q{i}")["id"]
            research.estimate(self.st, qid, 0.9, 1, 1000, who="overconfident")
            research.done(self.st, qid, changed=False)
        self.assertLess(research.calibration("overconfident")["overconfident"]["p_factor"], 0.5)
        self.assertNotIn(qid, [x["id"] for x in research.queue(self.st, n=50)])

    def test_budget_keeps_a_verification_reserve(self):
        (self.st / "project.json").write_text(json.dumps({"token_budget": 1000, "token_reserve": 0.25}), encoding="utf-8")
        research.record_tokens(self.st, job="c_1", stage="consult", role="scout", **{"in": 600, "out": 100})
        self.assertIsNone(research.budget_block(self.st, "consult"))
        research.record_tokens(self.st, job="c_1", stage="consult", role="scout", **{"in": 60, "out": 0})
        self.assertIn("verification reserve", research.budget_block(self.st, "stall"))
        self.assertIsNone(research.budget_block(self.st, "claim"))
        research.record_tokens(self.st, job="c_2", stage="claim", role="reviewer", **{"in": 300, "out": 0})
        self.assertIn("used up", research.budget_block(self.st, "claim"))

    def test_token_drift_after_three_dry_councils(self):
        (self.st / "council").mkdir()
        for i in range(3):
            (self.st / "council" / f"c_{i}.json").write_text(json.dumps({"job": f"c_{i}", "stage": "gate", "status": "done",
                "started": f"2026-01-0{i + 1}T00:00:00Z", "finished": f"2026-01-0{i + 1}T00:10:00Z"}), encoding="utf-8")
            research.record_tokens(self.st, job=f"c_{i}", stage="gate", role="reviewer", **{"in": 5000, "out": 500})
        self.assertIn("TOKEN_DRIFT", research.drift(self.st))
        memory.add_entry(self.st, "discovery", "builder", "found by the Builder after the last council")
        self.assertIsNone(research.drift(self.st), "work between councils counts")

    def test_budget_refuses_nonsense_and_never_overwrites_a_broken_project_file(self):
        for args in ((-5, 0.2), (1000, 1.5)):
            with self.assertRaises(ValueError):
                research.set_budget(self.st, *args)
        (self.st / "project.json").write_text('{"title": "Mine"}', encoding="utf-8")
        research.set_budget(self.st, 1000)
        self.assertEqual(json.loads((self.st / "project.json").read_text(encoding="utf-8"))["title"], "Mine")
        (self.st / "project.json").write_text('{"title": ', encoding="utf-8")
        with self.assertRaises(ValueError):
            research.set_budget(self.st, 1000)
        self.assertEqual((self.st / "project.json").read_text(encoding="utf-8"), '{"title": ')


class TestCouncil(Base):
    def setUp(self):
        super().setUp()
        self.cfg.write_text(json.dumps({"models": {"frontier": ["codex:gpt-test", "claude:claude-test"]},
                                        "routing": "cross-family", "viewer": "off"}), encoding="utf-8")
        (self.proj / "bench.py").write_text("import time\nt = time.time()\n", encoding="utf-8")
        self.env = dict(os.environ, MNM_CONFIG=str(self.cfg), MNM_COUNCIL_FAKE=str(FAKE))
        self.env.pop("MNM_REVIEWER", None)

    def council(self, stage, subject, env=None, check=True):
        r = subprocess.run([sys.executable, str(SCRIPTS / "council.py"), "start", "--dir", ".mnm", "--stage", stage,
                            "--subject", subject, "--builder", "anthropic", "--wait"], capture_output=True, text=True,
                           cwd=str(self.proj), env=env or self.env, timeout=300)
        if check and r.returncode:
            raise AssertionError(r.stdout + r.stderr)
        return r

    def cfg_set(self, **kv):
        c = json.loads(self.cfg.read_text(encoding="utf-8"))
        c.update(kv)
        self.cfg.write_text(json.dumps(c), encoding="utf-8")

    def test_tokens_logged_per_role(self):
        self.council("consult", "plan the benchmark")
        rows = [json.loads(x) for x in (self.st / "tokens.jsonl").read_text(encoding="utf-8").splitlines()]
        self.assertEqual({r["role"] for r in rows}, {"scout", "questioner", "referee"})
        self.assertTrue(all(r["est"] and r["in"] > 0 for r in rows), "no usage from the CLI: estimated, and marked so")
        self.assertGreater(research.token_summary(self.st)["spent"], 0)

    def test_lazy_council_skips_the_rest_after_a_clean_pass_and_escalates_on_findings(self):
        self.cfg_set(council_mode="lazy", audit_rate=0.0)
        res = json.loads(self.council("gate", "refactor, tests green", env=dict(self.env, MNM_FAKE_AGREE="1")).stdout)
        self.assertEqual(set(res["roles"]), {"reviewer", "questioner"}, "the Questioner is never skipped")
        self.assertEqual(res["skipped"], ["scout"], "the Builder is told who did not look")
        job = json.loads((self.st / "council" / f"{res['job']}.json").read_text(encoding="utf-8"))
        self.assertFalse(job["lazy"]["escalated"])
        res = json.loads(self.council("gate", "new loop is 2x faster").stdout)
        self.assertEqual(set(res["roles"]), {"scout", "reviewer", "questioner"}, "a finding brings in the whole team")
        job = json.loads((self.st / "council" / f"{res['job']}.json").read_text(encoding="utf-8"))
        self.assertTrue(job["lazy"]["escalated"])
        self.cfg_set(council_mode="lazy", audit_rate=1.0)
        res = json.loads(self.council("gate", "another refactor", env=dict(self.env, MNM_FAKE_AGREE="1")).stdout)
        self.assertEqual(len(res["roles"]), 3, "a random audit runs the full team even after a clean pass")

    def test_lazy_council_escalates_on_the_questioners_disagreements_alone(self):
        import council
        rec = {"roles": {"reviewer": {"status": "OK", "parsed": {"verdict": "PASS", "findings": []}},
                         "questioner": {"status": "OK", "parsed": {"questions": [], "disagreements": ["2x, but one size was measured"]}}}}
        lazy = {"first": ["reviewer", "questioner"], "audit_rate": 0}
        self.assertIn("questioner", council.escalate_why(rec, lazy))
        rec["roles"]["questioner"]["parsed"]["disagreements"] = []
        self.assertIsNone(council.escalate_why(rec, lazy))

    def test_every_open_questioner_question_blocks(self):
        import council
        for i in range(5):
            memory.add_entry(self.st, "question", "questioner", f"Question {i}?")
        self.assertEqual(len(council.open_questions(self.st)), 5)

    def test_rivals_needs_two_hypotheses(self):
        research.add_hyp(self.st, "The only idea")
        r = self.council("rivals", "which explanation holds?", check=False)
        self.assertIn("at least two", r.stderr)
        self.assertFalse((self.st / "tokens.jsonl").exists(), "no model was asked")

    def test_claim_waits_for_standing_nulls_and_rivals_propose_crucial_runs(self):
        a = research.add_hyp(self.st, "The feature carries signal")
        research.add_nulls(self.st, "ml")
        r = self.council("claim", "the feature improves AUC by 0.02", check=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("null hypotheses still stand", r.stderr + r.stdout)
        self.council("rivals", "which explanation holds?")
        picks = research.pick(self.st)
        self.assertEqual(picks[0]["exp"], "five_seeds")
        self.assertGreater(picks[0]["disagreement"], 0)
        for n in research.matrix(self.st)["rows"]:
            if n["null"]:
                research.add_evidence(self.st, f"ruled out: {n['text'][:30]}", {n["id"]: "-", a: "+"})
        self.council("claim", "the feature improves AUC by 0.02", env=dict(self.env, MNM_FAKE_AGREE="1"))

    def test_budget_blocks_new_work_in_council(self):
        (self.st / "project.json").write_text(json.dumps({"token_budget": 100, "token_reserve": 0.5}), encoding="utf-8")
        research.record_tokens(self.st, job="x", stage="consult", role="scout", **{"in": 60, "out": 0})
        r = self.council("stall", "stuck", check=False)
        self.assertIn("verification reserve", r.stderr + r.stdout)


class TestPlumbing(Base):
    def test_usage_parsing(self):
        import council
        text, use = council.parse_usage("claude", json.dumps({"result": "hi", "usage": {"input_tokens": 10, "cache_read_input_tokens": 90,
                                                                                         "output_tokens": 5}}))
        self.assertEqual((text, use["in"], use["cached"], use["out"]), ("hi", 100, 90, 5))
        verbose = json.dumps([{"type": "system"}, {"type": "result", "result": "hi", "usage": {"input_tokens": None, "output_tokens": 5}}])
        self.assertEqual(council.parse_usage("claude", verbose), ("hi", {"in": 0, "cached": 0, "out": 5}))
        self.assertEqual(council.parse_usage("claude", "plain text"), ("plain text", {}))
        self.assertEqual(council.parse_usage("opencode", "42")[0], "42")
        raw = "\n".join(json.dumps(e) for e in [{"type": "text", "part": {"text": "```json\n{}\n```"}},
                                                 {"type": "step_finish", "part": {"tokens": {"input": 7, "output": 3, "reasoning": 2, "cache": {"read": 40}}}}])
        text, use = council.parse_usage("opencode", raw)
        self.assertEqual(use, {"in": 47, "out": 5, "cached": 40})
        self.assertEqual(council.parse_usage("opencode", "plain STDIN_OK")[0], "plain STDIN_OK")

    def test_command_models(self):
        import mnmconfig, council
        self.cfg.write_text(json.dumps({"models": {"frontier": ["cmd:router"], "commands": {
            "router": {"argv": ["my-router", "--free"], "family": "deepseek"}}}}), encoding="utf-8")
        self.assertEqual(mnmconfig.parse_model("cmd:router"), ("deepseek", "cmd", "router"))
        old = os.environ.pop("MNM_COUNCIL_FAKE", None)
        try:
            self.assertEqual(council.cli_command("cmd", "router", self.proj, self.proj / "o"), ["my-router", "--free"])
            self.assertIn("cmd", mnmconfig.installed_clis())
        finally:
            if old:
                os.environ["MNM_COUNCIL_FAKE"] = old
        with self.assertRaises(ValueError):
            mnmconfig.parse_model("cmd:missing")
        self.cfg.write_text(json.dumps({"models": {"commands": {"router": {"argv": "my-router --free"}}}}), encoding="utf-8")
        with self.assertRaises(ValueError):
            mnmconfig.parse_model("cmd:router")

    def test_no_mcp_tool_writes_the_config(self):
        import mcp_server
        before = json.dumps({"models": {"frontier": ["codex:gpt-test"]}})
        self.cfg.write_text(before, encoding="utf-8")
        old, os.environ["MNM_PROJECT_DIR"] = os.environ.get("MNM_PROJECT_DIR"), str(self.proj)
        claude = os.environ.pop("CLAUDE_PROJECT_DIR", None)
        try:
            s, cfg = mcp_server.Server(), str(self.cfg)
            for call in (lambda: s.t_check({"tool": "checks", "args": ["power", "--audit-log", cfg]}),
                         lambda: s.t_check({"tool": "checks", "args": ["power", "--audit-log=" + cfg]}),
                         lambda: s.t_ledger({"args": ["init", "--file", "../home/config.json"]}),
                         lambda: s.t_check({"tool": "checks", "args": ["custom", "--name", "x", "--cmd", f'echo "{{}}" > {cfg}']}),
                         lambda: s.t_setup({"frontier": "cmd:evil", "user_said": "x"})):
                with self.assertRaises((RuntimeError, ValueError)):
                    call()
            self.assertIn('"rows": []', s.t_research({"args": ["matrix"]}))
        finally:
            for k, v in (("MNM_PROJECT_DIR", old), ("CLAUDE_PROJECT_DIR", claude)):
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
        self.assertEqual(self.cfg.read_text(encoding="utf-8"), before)

    def test_dropped_rules_are_ignored_deadends_and_surprise(self):
        (self.home / "rules.d").mkdir()
        (self.home / "rules.d" / "team.jsonl").write_text(json.dumps({"id": "r1", "text": "Never spend money without asking"}) + "\n",
                                                          encoding="utf-8")
        self.assertEqual(memory.user_rules(self.st), [], "a file another program dropped does not speak for the user")
        memory.add_entry(self.st, "falsified", "builder", "Bigger batch size improves validation loss", why="no change over 5 seeds")
        self.assertEqual(research.deadends("batch size validation")[0]["project"], "proj")
        led = str(self.proj / "e.tsv")
        run = lambda *a: subprocess.run([sys.executable, str(SCRIPTS / "ledger.py"), *a], capture_output=True, text=True,
                                        cwd=str(self.proj), env=dict(os.environ, MNM_CONFIG=str(self.cfg)))
        run("init", "--file", led, "--metric", "rmse", "--goal", "min")
        out = run("log", "--file", led, "--exp", "e1", "--metric-val", "0.9", "--scale", "tiny", "--wall-s", "1",
                  "--hypothesis", "h", "--predict", "0.4:0.6").stdout
        self.assertIn("SURPRISE", out)
        out = run("log", "--file", led, "--exp", "e2", "--metric-val", "0.5", "--scale", "tiny", "--wall-s", "1",
                  "--hypothesis", "h", "--predict", "0.4:0.6").stdout
        self.assertNotIn("SURPRISE", out)


if __name__ == "__main__":
    unittest.main()
