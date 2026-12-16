"""council.py run from start to finish with fake_model.py as every reviewer."""
import json
import os
import re
import subprocess
import sys
import threading
import time
from unittest import mock

from helpers import SCRIPTS_DIR, ProjectTestCase, read_jsonl

import chat
import council
import sessions


class TestRunningACouncil(ProjectTestCase):
    def test_reviewers_picked_in_the_swarm_count_here_too(self):
        def chosen():
            code = "import sys; sys.path.insert(0, sys.argv[1]); import mnmconfig as m; print(m.frontier_models(), m.models_chosen())"
            return subprocess.run([sys.executable, "-c", code, str(SCRIPTS_DIR)], capture_output=True, text=True, env=self.env).stdout.strip()
        swarm = self.cfg.parent / "swarm.json"
        swarm.write_text(json.dumps({"roles": {"council": ["claude-opus-5-5"]}}), encoding="utf-8")
        self.assertEqual(chosen(), "[] False", "only Reviewers is that choice")
        swarm.write_text(json.dumps({"roles": {"reviewer": ["claude-opus-5-5", "*astra*"]}}), encoding="utf-8")
        self.assertEqual(chosen(), "['claude-opus-5-5'] True")
        self.set_models(["codex:gpt-test"])
        self.assertEqual(chosen(), "['codex:gpt-test'] True", "what was named for this skill wins")

    def test_council_refuses_without_user_models(self):
        r = self.start_council("gate", "x", "--wait", check=False)
        self.assertEqual(r.returncode, 3)
        self.assertIn("MNM_NEEDS_USER", r.stderr)

    def test_scout_runs_cheap_only_when_the_user_allowed_it(self):
        cfg = {"models": {"frontier": ["codex:gpt-test", "claude:claude-test"],
                          "cheap": ["opencode:opencode/deepseek-test-free"]},
               "routing": "cross-family", "viewer": "off"}
        self.cfg.write_text(json.dumps(cfg), encoding="utf-8")
        res = self.run_council("consult", "plan", "--builder", "anthropic")
        self.assertTrue(all(i["tier"] == "frontier" for i in res["roles"].values()), "cheap list alone is not consent")
        cfg["cheap_roles"] = ["scout", "questioner", "referee"]  # only the Scout may actually go cheap
        self.cfg.write_text(json.dumps(cfg), encoding="utf-8")
        res = self.run_council("consult", "plan 2", "--builder", "anthropic")
        self.assertEqual(res["roles"]["scout"]["model"], "opencode:opencode/deepseek-test-free")
        self.assertEqual(res["roles"]["scout"]["tier"], "cheap")
        for role in ("questioner", "referee"):
            self.assertEqual(res["roles"][role]["model"], "codex:gpt-test")
            self.assertEqual(res["roles"][role]["tier"], "frontier")

    def test_stage_runs_every_role_and_records_results(self):
        self.set_models(["codex:gpt-test", "claude:claude-test"])
        env = dict(self.env, MNM_FAKE_MODE="bad_first")
        res = self.run_council("claim", "new loop is 2x faster", "--builder", "anthropic", env=env)
        self.assertEqual(set(res["roles"]), {"scout", "reviewer", "questioner", "referee"})
        for role, info in res["roles"].items():
            self.assertEqual(info["status"], "OK", role)
            self.assertEqual(info["model"], "codex:gpt-test")  # cross-family from an Anthropic builder
        self.assertEqual(res["verdict"], "FIX_FIRST")
        job = json.loads((self.state / "council" / f"{res['job']}.json").read_text(encoding="utf-8"))
        self.assertEqual(len(job["roles"]["reviewer"]["attempts"]), 2, "first reply broke the contract and was retried")
        # A rubber-stamp ACCEPT with no checklist is sent back; the retry has to go through every garbage check.
        self.assertEqual(len(job["roles"]["referee"]["attempts"]), 2)
        self.assertIn("`checked` skips goal_swap", " ".join(job["roles"]["referee"]["attempts"][0]["errors"]))
        self.assertEqual(res["referee"], "MAJOR_REVISION")
        mem = (self.state / "memory.jsonl").read_text(encoding="utf-8")
        self.assertIn("Does the gain survive at 10x", mem)
        self.assertIn("hyperfine", mem)
        audits = (self.state / "audits.jsonl").read_text(encoding="utf-8")
        self.assertIn('"check": "council"', audits)

        consult = self.run_council("consult", "plan")
        self.assertEqual(set(consult["roles"]), {"scout", "questioner", "referee"})
        # With no Reviewer, the Referee's verdict is the council's: an idea it rejects must be reported like a KILL.
        self.assertEqual(consult["verdict"], "FIX_FIRST")

    def test_replies_that_never_comply_are_rejected_not_recorded(self):
        self.set_models(["codex:gpt-test"])
        env = dict(self.env, MNM_FAKE_MODE="always_bad")
        res = self.run_council("gate", "x", env=env)
        self.assertEqual({i["status"] for i in res["roles"].values()}, {"REJECTED"})
        self.assertEqual(res["verdict"], "INCOMPLETE")
        mem = self.state / "memory.jsonl"
        self.assertFalse(mem.exists() and "Try a bigger cache" in mem.read_text(encoding="utf-8"))

    def test_detached_council_survives_concurrent_polling(self):
        self.set_models(["codex:gpt-test"])
        env = dict(self.env, MNM_FAKE_SLEEP="1.5", MNM_FAKE_MODE="bad_first")
        for _ in range(2):
            start = json.loads(self.start_council("gate", "x", env=env).stdout)
            path = self.state / "council" / f"{start['job']}.json"
            deadline = time.time() + 60
            while time.time() < deadline:  # hammer the file like mnm_wait does
                try:
                    if json.loads(path.read_text(encoding="utf-8")).get("status") == "done":
                        break
                except (OSError, ValueError):
                    pass
            final = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(final["status"], "done")
            self.assertEqual({r["status"] for r in final["roles"].values()}, {"OK"}, final["roles"].keys())

    def test_a_job_file_that_is_being_saved_still_counts(self):
        """Reading it in that moment lost a role's message, and let a second council start."""
        p = self.state / "council" / "c_ab12.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        whole = json.dumps({"job": "c_ab12", "status": "running", "roles": {"scout": {}}})
        for seen in (lambda: chat.council_post_ok(self.state, "scout", "council:c_ab12"), lambda: council.pending_jobs(self.state)):
            p.write_text(whole[:20], encoding="utf-8")
            saved = threading.Timer(0.3, p.write_text, [whole], {"encoding": "utf-8"})
            saved.start()
            self.assertTrue(seen())
            saved.join()


class TestDebate(ProjectTestCase):
    def test_roles_debate_each_other_and_the_reviewer_may_change_its_verdict(self):
        self.set_models(["codex:gpt-test"])
        env = dict(self.env, MNM_FAKE_VERDICT2="PASS")
        res = self.run_council("gate", "x", env=env)
        self.assertEqual(res["verdict"], "PASS")
        self.assertEqual(res["verdict_round1"], "FIX_FIRST")
        for role, info in res["roles"].items():
            self.assertEqual(info["debate"]["status"], "OK", role)
        job = json.loads((self.state / "council" / f"{res['job']}.json").read_text(encoding="utf-8"))
        msgs = read_jsonl(self.state / "messages.jsonl")
        first_ids = {job["roles"][r]["msg_id"] for r in job["roles"]}
        replies = [m for m in msgs if m.get("reply_to")]
        self.assertEqual(len(replies), 3, "each debate reply answers a round-1 message")
        self.assertTrue(all(m["reply_to"] in first_ids for m in replies))
        mem = (self.state / "memory.jsonl").read_text(encoding="utf-8")
        self.assertIn("questioner disputes", mem)
        self.assertEqual({s["phase"] for s in job["roles"].values()}, {"done"})

        # a debate reply that breaks its contract is rejected; round 1 stands
        res = self.run_council("gate", "y", env=dict(self.env, MNM_FAKE_DEBATE="bad"))
        self.assertEqual(res["verdict"], "FIX_FIRST")
        self.assertEqual({i["debate"]["status"] for i in res["roles"].values()}, {"REJECTED"})
        chat_log = (self.state / "messages.jsonl").read_text(encoding="utf-8")
        self.assertNotIn("debate reply rejected", chat_log)  # rule breaks go to Details, not the user's chat
        self.assertNotIn("has no checkable evidence", chat_log)

        # A partly bad debate reply keeps its valid points instead of losing the whole reply.
        mixed = {"responses": [{"to": "reviewer", "about": "x", "stance": "agree", "point": "Agreed."},
                               {"to": "reviewer", "about": "y", "stance": "dispute", "point": "No.", "evidence": "vibes"}],
                 "chat": ["Agreed on x."]}
        self.assertTrue(council.validate_debate("scout", mixed, ["reviewer"], self.proj, self.state))
        self.assertEqual(council.validate_debate("scout", dict(mixed, responses=mixed["responses"][:1]), ["reviewer"],
                                                 self.proj, self.state), [])
        # Nothing new to say is allowed, and posts nothing.
        self.assertEqual(council.validate_debate("scout", {"responses": [], "chat": []}, ["reviewer"], self.proj, self.state), [])
        # Chat stays chat: walls of text and Questioner statements are sent back.
        self.assertTrue(council._chat_errs("reviewer", ["word " * 130]))  # padding is sent back
        dense = "Gate E scores the RFT pool: " + " ".join(f"PLAN.md:{i} 0.{i}2 -> 0.9{i}" for i in range(60))
        self.assertEqual(council._chat_errs("reviewer", [dense]), [])  # numbers and references don't count
        self.assertTrue(council._chat_errs("questioner", ["I agree with the Reviewer."]))

        # the user can switch the round off
        res = self.run_council("gate", "z", env=dict(self.env, MNM_DEBATE="0"))
        self.assertTrue(all("debate" not in i for i in res["roles"].values()))

    def test_no_debate_when_the_roles_agree(self):
        self.set_models(["codex:gpt-test"])
        res = self.run_council("gate", "x", env=dict(self.env, MNM_FAKE_AGREE="1"))
        self.assertEqual(res["verdict"], "PASS")
        self.assertIsNone(res["debate"])
        self.assertTrue(all("debate" not in i for i in res["roles"].values()))


class TestQuestions(ProjectTestCase):
    """The Questioner asks, somebody answers, and he examines the answer."""

    def test_questioner_examines_the_builders_answers(self):
        # Socratic loop: questions -> the Builder answers with evidence -> the Questioner follows up on
        # the answer or settles it. A reply that ignores an answer is sent back.
        self.set_models(["codex:gpt-test"])
        self.run_council("consult", "plan")
        qs = [i for i, e in self.memory_by_id().items() if e["kind"] == "question"]
        self.assertTrue(qs)
        q1 = qs[0]
        self.mem("answer", "--id", q1, "--text", "Yes, measured at 10x", "--evidence", "bench.py:2")
        self.assertEqual(self.memory_by_id()[q1]["status"], "answered")
        res = self.run_council("followup", "answers")
        self.assertEqual(set(res["roles"]), {"questioner"})
        self.assertEqual(res["roles"]["questioner"]["status"], "OK")
        mem = self.memory_by_id()
        self.assertEqual(mem[q1]["status"], "resolved")
        self.assertIn("followed up", mem[q1]["resolution"])
        child = [e for e in mem.values() if e.get("parent") == q1]
        self.assertTrue(child and child[0]["text"].endswith("?"), "the next question continues the answer")

        # Ignoring an answer breaks the contract.
        self.mem("answer", "--id", child[0]["id"], "--text", "Not tested yet")
        res = self.run_council("followup", "answers", env=dict(self.env, MNM_FAKE_MODE="always_bad"))
        self.assertEqual(res["roles"]["questioner"]["status"], "REJECTED")

        # A questions-only council does not count as reviewing work.
        self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "loop is 2x faster")
        self.run_council("followup", "answers")
        self.assertIn("Work was recorded since the last council", self.guard("stop"))

    def test_questions_get_answered_before_a_claim(self):
        self.set_models(["codex:gpt-test"])
        st = self.state
        sid = sessions.start(st, "make the parser 2x faster", "investigate", [])["id"]
        env = dict(self.env, MNM_SESSION=sid)
        # Only details is sent back: one question has to zoom out (approach, cost or feasibility).
        details = {"questions": [{"q": "Was warmup excluded?", "targets": "bench.py", "level": "detail"}],
                   "chat": ["Was warmup excluded?"]}
        errs = council.validate("questioner", details, self.proj, st, {"stage": "gate"})
        self.assertTrue(any("Zoom out" in e for e in errs))
        self.assertFalse(any("Zoom out" in e for e in council.validate("questioner", details, self.proj, st, {"stage": "followup"})))
        five = dict(details, questions=[dict(details["questions"][0], level="cost")] * 5)
        self.assertTrue(any("1 to 4" in e for e in council.validate("questioner", five, self.proj, st, {"stage": "gate"})))

        # In the debate, the Scout settles the Questioner's question with a source: recorded as its answer.
        res = self.run_council("gate", "x", env=env)
        q = self.memory_by_id()[res["next"].split("\n- ")[1].split(":")[0]]
        self.assertEqual((q["status"], q["answered_by"]), ("answered", "scout"))
        self.assertIn("answered by the scout", res["next"])

        # Without a debate nobody answers, so the claim waits for the Builder, and so does the end of the turn.
        res = self.run_council("gate", "y", env=dict(env, MNM_DEBATE="0"))
        job = json.loads((st / "council" / f"{res['job']}.json").read_text(encoding="utf-8"))
        self.assertTrue(job["questions"], json.dumps({k: job.get(k) for k in ("roles", "record_problems")})[-3000:])
        r = self.start_council("claim", "2x faster", "--wait", env=env, check=False)
        self.assertEqual(r.returncode, 3)
        self.assertIn("unanswered", r.stderr)
        self.assertNotIn("unanswered", self.guard("stop", sid="other-chat"), "another chat is never blocked by this chat's questions")
        self.guard("posttool", sid="h1", tool_name="mcp__mnm__mnm_start",  # this chat started the MnM session
                   tool_response=[{"type": "text", "text": f"MnM started\nNew session {sid}"}])
        self.assertIn("question(s) from your councils are unanswered", self.guard("stop", sid="h1"))
        for mid in re.findall(r"- (mem_\w+):", r.stderr):
            self.mem("answer", "--id", mid, "--text", "Unknown; a 10x run costs 2 min", env=env)
        self.assertIn("questioner", self.run_council("claim", "2x faster", env=env)["roles"])

        # A followup only narrows: no new lines of questioning, and a chain stops at 3 questions.
        ids = []
        for i in range(3):
            parent = ["--parent", ids[-1]] if ids else []
            ids.append(self.mem("add", "--kind", "question", "--who", "questioner", "--text", f"chain {i}?", *parent)["id"])
        fu = {"stage": "followup", "to_examine": [ids[1]]}
        ok = {"examined": [{"id": ids[1], "action": "follow_up", "why": "rests on one machine"}],
              "questions": [{"q": "Which machine?", "targets": "answer", "level": "detail", "parent": ids[1]}], "chat": ["Which machine?"]}
        self.assertEqual(council.validate("questioner", ok, self.proj, st, fu), [])
        wide = dict(ok, questions=ok["questions"] + [{"q": "Why this approach?", "targets": "plan", "level": "approach", "parent": None}])
        self.assertTrue(any("new line of questioning" in e for e in council.validate("questioner", wide, self.proj, st, fu)))
        deep = {"examined": [{"id": ids[2], "action": "follow_up", "why": "x"}],
                "questions": [{"q": "And then?", "targets": "answer", "level": "detail", "parent": ids[2]}], "chat": ["And then?"]}
        self.assertTrue(any("Settle" in e for e in council.validate("questioner", deep, self.proj, st, {"stage": "followup", "to_examine": [ids[2]]})))

        # One council at a time per chat: a second one started in parallel is refused, not run twice.
        slow = dict(env, MNM_FAKE_SLEEP="6")  # longer than a busy computer takes to start the second
        first = json.loads(self.start_council("followup", "a", env=slow).stdout)
        r = self.start_council("followup", "a", env=slow, check=False)
        self.assertEqual(r.returncode, 3)
        self.assertIn(f"Council {first['job']} (followup, topic main) is still running", r.stderr)
        # Separate lines of work run in parallel under their own topic, each with its own questions.
        speed = json.loads(self.start_council("gate", "s", "--topic", "Speed", env=dict(slow, MNM_DEBATE="0")).stdout)
        self.assertEqual(speed["topic"], "speed")
        deadline = time.time() + 60
        while time.time() < deadline and any(council.read_job(st, j).get("status") != "done" for j in (first["job"], speed["job"])):
            time.sleep(0.3)
        mem = self.memory_by_id()
        speed_qs = [e for e in mem.values() if e["kind"] == "question" and e["status"] == "open" and "topic:speed" in e.get("tags", [])]
        self.assertTrue(speed_qs, "the speed council's questions are filed under its topic")
        for e in mem.values():  # answer everything except the speed topic's questions
            if e["kind"] == "question" and e["status"] == "open" and e not in speed_qs:
                self.mem("answer", "--id", e["id"], "--text", "measured", env=env)
        r = self.start_council("claim", "c", "--topic", "speed", "--wait", env=env, check=False)
        self.assertEqual(r.returncode, 3, "the speed claim waits for the speed questions")
        res = self.run_council("claim", "c", "--topic", "optimization", env=env)
        self.assertEqual(res["topic"], "optimization", "another topic is not blocked by them")


class TestACouncilAlwaysEnds(ProjectTestCase):
    def job(self, **kw):
        rec = {"job": "c_abcdef1234", "stage": "gate", "status": "running", "subject": "x", "started": council.now(),
               "roles": {"reviewer": {"status": "running", "cli": "codex", "model": "m"}}, **kw}
        council.write_job(self.state, rec)
        return rec

    def test_a_reviewer_that_never_answers_is_stopped_with_everything_it_started(self):
        # Like codex.cmd: the program we start hands its pipes to a child, and the child hangs.
        code = "import subprocess, sys; subprocess.run([sys.executable, '-c', 'import time; time.sleep(25)'])"
        start = time.time()
        with mock.patch.object(council, "cli_command", return_value=[sys.executable, "-c", code]), mock.patch.object(council, "ROLE_TIMEOUT_S", 2):
            with self.assertRaises(Exception):
                council.call_model("codex", "m", "prompt", self.proj)
        self.assertLess(time.time() - start, 15)

    def test_a_council_whose_process_died_is_closed_and_is_no_review(self):
        self.set_models(["codex:gpt-test"])
        self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "the loop is slow")
        dead = subprocess.Popen([sys.executable, "-c", ""])
        dead.wait()
        self.job(worker=dead.pid)
        self.assertEqual(council.pending_jobs(self.state), [])
        rec = council.read_job(self.state, "c_abcdef1234")
        self.assertEqual((rec["status"], rec["verdict"], rec["roles"]["reviewer"]["status"]), ("done", "INCOMPLETE", "FAILED"))
        stop = lambda text: json.loads(self.guard("stop", last_assistant_message=text) or "{}")
        self.assertIn("nothing was reviewed", stop("All good.")["reason"])
        self.assertIn("claim", stop("It is 2x faster.")["reason"])
        self.assertEqual(stop("The council gave no valid reply, so this is UNREVIEWED."), {})

    def test_a_council_that_works_is_left_alone(self):
        self.assertEqual(council.settle(self.state, self.job(worker=os.getpid()))["status"], "running")
        self.assertEqual(council.settle(self.state, self.job())["status"], "running", "it has only just begun")

    def test_a_council_that_breaks_does_not_stay_running(self):
        self.job()
        with mock.patch.object(council, "_wave", side_effect=OSError("disk full")), self.assertRaises(OSError):
            council.run_job(self.state, "c_abcdef1234")
        rec = council.read_job(self.state, "c_abcdef1234")
        self.assertEqual((rec["status"], rec["verdict"]), ("done", "INCOMPLETE"))
        self.assertIn("disk full", rec["error"])
