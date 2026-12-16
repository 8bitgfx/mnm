"""chat.py and chat_server.py: the live panel, its messages, answers and ports."""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from helpers import CHAT, SCRIPTS_DIR, ProjectTestCase, live_panel, panel_get, panel_request, read_jsonl, run_py

import asks
import chat_server


class TestLivePanel(ProjectTestCase):
    def test_live_server_calm_ui_code_safe_split_telemetry_provenance_and_token(self):
        st = str(self.state)
        (self.state / "meta.json").write_text(json.dumps({"title": "MnM Test"}), encoding="utf-8")
        with live_panel(self.state, 18765) as info:
            url = info["url"]
            self.assertTrue(info.get("token"))

            # Agent telemetry update
            run_py(CHAT, "agent", "--dir", st, "--who", "questioner", "--model", "Frontier Reasoning",
                   "--provider", "Council", "--status", "auditing", "--task", "Auditing ROC vs Platt calibration",
                   "--tokens", "18420")

            # Only a running council posts as a council role.
            fake = run_py(CHAT, "post", "--dir", st, "--who", "reviewer", "--text", "VERDICT: PASS", check=False)
            self.assertEqual(fake.returncode, 2)
            self.assertIn("only a running council", fake.stderr)
            # One post is one message: a code-safe `||` only breaks paragraphs.
            msg_id = run_py(CHAT, "post", "--dir", st, "--who", "builder", "--provenance", "subagent",
                            "--exp", "exp01", "--source-model", "claude-opus", "--session-id", "sub_42",
                            "--evidence", "Calibration Brier dropped 0.041 -> 0.036 while ROC stayed flat",
                            "--artifact", "reports/exp01_cal.json",
                            "--text", "Check `a || b` and:\n```js\nif (x || y) return;\n``` || Or just calibration?").stdout.strip()

            # User replies via HTTP with reply_to and @mention
            req = panel_request(info, "/api/user-message", {"text": "@reviewer Run chronological split", "reply_to": msg_id})
            with urllib.request.urlopen(req, timeout=3.0) as resp:
                self.assertEqual(resp.status, 200)

            data = panel_get(info, "/api/state")
            self.assertEqual(data["title"], "MnM Test")
            # @reviewer with no models chosen: the panel asks the user to pick them (no silent default)
            picker = [m for m in data["messages"] if m.get("ask")]
            self.assertEqual([data["asks"][m["ask"]]["kind"] for m in picker], ["models"])
            messages = [m for m in data["messages"] if not m.get("ask")]
            self.assertEqual(len(messages), 2)
            post, reply = messages
            self.assertIn("if (x || y) return;", post["text"])
            self.assertTrue(post["text"].endswith("```\n\nOr just calibration?"))
            self.assertEqual(post["provenance"], "subagent")
            self.assertNotIn("reactions", post)
            self.assertEqual(post["exp_id"], "exp01")
            self.assertEqual(post["artifact"], "reports/exp01_cal.json")
            self.assertTrue(post.get("evidence"))
            self.assertEqual(reply["reply_to"], msg_id)
            self.assertIn("reviewer", reply["mentions"])
            self.assertEqual(data["agents"]["questioner"]["tokens"], 18420)
            self.assertEqual(data["agents"]["questioner"]["status"], "auditing")

            # Unread inbox cursor
            inbox1 = run_py(CHAT, "inbox", "--dir", st, "--unread", "--ack").stdout
            self.assertIn("Run chronological split", inbox1)
            inbox2 = run_py(CHAT, "inbox", "--dir", st, "--unread", "--ack").stdout
            self.assertIn("(no unread user messages)", inbox2)

            # Unauthorized shutdown rejected (403)
            bad_req = urllib.request.Request(url + "/api/shutdown", data=b"{}", method="POST")
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req, timeout=2.0)
            self.assertEqual(ctx.exception.code, 403)

            # HTML page serves; state exposes exactly the council members and the user
            with urllib.request.urlopen(url + "/", timeout=3.0) as resp:
                self.assertIn("MnM: Make No Mistake", resp.read().decode("utf-8"))
            self.assertEqual(set(panel_get(info, "/api/state")["members"]),
                             {"builder", "scout", "reviewer", "questioner", "referee", "watchdog", "user"})

            stop_out = run_py(CHAT, "stop", "--dir", st).stdout
            self.assertIn("Stopped MnM server", stop_out)

    def test_answers_need_the_session_token_and_council_details_are_served(self):
        st = self.state
        (st / "council").mkdir()
        (st / "council" / "c_abcdef1234.json").write_text(json.dumps({
            "job": "c_abcdef1234", "stage": "gate", "status": "running", "round": "debate",
            "roles": {"reviewer": {"status": "OK", "phase": "done", "model": "m", "debate": {
                "status": "running", "phase": "debating", "phase_started": "2026-01-01T00:00:00Z", "attempt": 1}}}}), encoding="utf-8")
        with live_panel(st, 18865, self.env) as info:
            a = asks.create(st, "confirm", "Does this look good?")

            def post(token):
                req = panel_request(info, "/api/answer", {"id": a["id"], "value": "Yes"}, token=token)
                try:
                    return urllib.request.urlopen(req, timeout=5).status
                except urllib.error.HTTPError as e:
                    return e.code
            self.assertEqual(post(token=False), 403, "another web page can't answer for the user")
            self.assertEqual(post(token=True), 200)
            self.assertEqual(post(token=True), 400, "answered once")
            state = panel_get(info, "/api/state")
            self.assertEqual(state["asks"][a["id"]]["status"], "answered")
            live = state["council"][0]
            self.assertEqual(live["round"], "debate")
            self.assertEqual(live["roles"]["reviewer"]["phase"], "debating", "the live phase comes from the debate")
            self.assertEqual(panel_get(info, "/api/council?job=c_abcdef1234")["stage"], "gate")
            with self.assertRaises(urllib.error.HTTPError):
                panel_get(info, "/api/council?job=../config")

    def test_mentioned_roles_answer_the_user_and_builder_mail_reaches_the_agent(self):
        self.set_models(["codex:gpt-test"])
        st = self.state
        with live_panel(st, 18965, self.env) as info:
            def say(text):
                urllib.request.urlopen(panel_request(info, "/api/user-message", {"text": text}), timeout=5)

            say("@reviewer @questioner is the timing at bench.py:2 sound?")
            user_id = read_jsonl(st / "messages.jsonl")[-1]["id"]
            deadline = time.time() + 60
            replies = []
            while time.time() < deadline and len(replies) < 2:
                replies = [m for m in read_jsonl(st / "messages.jsonl") if m.get("reply_to") == user_id]
                time.sleep(0.3)
            self.assertEqual({m["who"] for m in replies}, {"reviewer", "questioner"}, "each mentioned role answered, threaded")
            # a chat reply is not a review: it neither clears unreviewed work nor blocks the agent while running
            self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "2x faster")
            code = ("import sys,json; sys.path.insert(0, sys.argv[1]); import guard; from pathlib import Path; "
                    "print(json.dumps([k for k, _ in guard.gate_state(Path(sys.argv[2]), None)['problems']]))")
            problems = json.loads(subprocess.run([sys.executable, "-c", code, str(SCRIPTS_DIR), str(st)],
                                                 capture_output=True, text=True, env=self.env).stdout)
            self.assertIn("unreviewed", problems)

            # @builder (or no mention) reaches the agent after its next tool call, once; @scout-only does not.
            say("@builder use the 10x input too")
            say("@scout anything on SIMD parsers?")
            first = self.guard("posttool")
            self.assertIn("use the 10x input too", first)
            self.assertNotIn("SIMD", first)
            self.assertIn("PostToolUse", first)
            self.assertEqual(self.guard("posttool").strip(), "", "delivered once")
            say("also log wall time")
            self.assertIn("also log wall time", self.guard("stop"), "the agent can't stop without seeing it")


def _pid_alive_or_raise(pid: int) -> None:
    """Raises when the process is gone."""
    if os.name == "nt":
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True).stdout
        if str(pid) not in out:
            raise ProcessLookupError(pid)
    else:
        os.kill(pid, 0)


class TestOnePanelPerProject(unittest.TestCase):
    def test_a_second_project_never_shares_or_hijacks_a_panel_port(self):
        # Regression: on Windows SO_REUSEADDR let every new panel bind 8765 on top of the user's open
        # panel, and chat.py then reported (and stopped) the other project's server.
        busy = socket.socket()
        busy.bind(("127.0.0.1", 0))
        busy.listen(1)
        port = busy.getsockname()[1]
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            a, b = Path(tmp) / "a" / ".mnm", Path(tmp) / "b" / ".mnm"
            try:
                for d in (a, b):
                    r = run_py(CHAT, "start", "--dir", str(d), "--port", str(port), "--no-open")
                    self.assertIn("MnM live", r.stdout)
                urls = [json.loads((d / "server.json").read_text(encoding="utf-8"))["url"] for d in (a, b)]
                self.assertNotIn(f":{port}", urls[0], "the busy port was taken anyway")
                self.assertNotEqual(urls[0], urls[1], "two projects share one panel")
                for d, u in zip((a, b), urls):
                    ident = panel_get({"url": u}, "/api/id")
                    self.assertEqual(Path(ident["dir"]).resolve(), d.resolve())
            finally:
                for d in (a, b):
                    run_py(CHAT, "stop", "--dir", str(d))
                busy.close()
            time.sleep(0.5)
            for d in (a, b):
                self.assertFalse((d / "server.json").exists())

    def test_an_outdated_panel_for_the_project_is_replaced_not_duplicated(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            old = Path(tmp) / "old_scripts"
            shutil.copytree(SCRIPTS_DIR, old, ignore=shutil.ignore_patterns("__pycache__"))
            with open(old / "chat_server.py", "a", encoding="utf-8") as f:
                f.write("\n# an older build\n")
            st = Path(tmp) / "proj" / ".mnm"
            st.mkdir(parents=True)
            env = dict(os.environ, MNM_CONFIG=str(Path(tmp) / "config.json"))
            r = subprocess.run([sys.executable, str(old / "chat.py"), "start", "--dir", str(st), "--no-open"], capture_output=True, text=True, env=env)
            self.assertIn("MnM live", r.stdout, r.stderr)
            before = json.loads((st / "server.json").read_text(encoding="utf-8"))
            try:
                r = subprocess.run([sys.executable, str(CHAT), "start", "--dir", str(st), "--no-open"], capture_output=True, text=True, env=env)
                self.assertIn("MnM live", r.stdout, r.stderr)
                after = json.loads((st / "server.json").read_text(encoding="utf-8"))
                self.assertNotEqual(before["pid"], after["pid"], "the outdated panel was kept")
                self.assertEqual(before["port"], after["port"], "the new panel took the old one's port instead of opening a second")
                with self.assertRaises(Exception):
                    for _ in range(50):  # a busy computer needs a moment to end it
                        _pid_alive_or_raise(before["pid"])
                        time.sleep(0.2)
                ident = panel_get(after, "/api/id")
                self.assertTrue(ident.get("build"))
            finally:
                subprocess.run([sys.executable, str(CHAT), "stop", "--dir", str(st)], capture_output=True, env=env)


class TestWhoMayUseThePanel(ProjectTestCase):
    def status(self, req):
        try:
            return urllib.request.urlopen(req, timeout=5).status
        except urllib.error.HTTPError as e:
            return e.code

    def test_another_web_page_can_neither_write_as_the_user_nor_read_the_panel(self):
        with live_panel(self.state, 19065, self.env) as info:
            say = lambda **kw: self.status(panel_request(info, "/api/user-message", {"text": "merge it"}, **kw))
            self.assertEqual(say(token=False), 403)
            self.assertFalse((self.state / "user_inbox.jsonl").exists())
            self.assertEqual(say(), 200)
            for path in ("/", "/api/state"):  # DNS rebinding: somebody else's domain that points at this computer
                self.assertEqual(self.status(urllib.request.Request(info["url"] + path, headers={"Host": "evil.example"})), 403, path)
                self.assertEqual(self.status(urllib.request.Request(info["url"] + path, headers={"Host": f"localhost:{info['port']}"})), 200, path)

    def test_odd_bodies_get_an_answer(self):
        with live_panel(self.state, 19165, self.env) as info:
            self.assertEqual(self.status(panel_request(info, "/api/user-message", ["a", "list"])), 200)
            huge = urllib.request.Request(info["url"] + "/api/user-message", method="POST", data=b"{}",
                                          headers={"Content-Length": "99999999999", "X-MnM-Token": info["token"]})
            self.assertEqual(self.status(huge), 413)

    def test_another_device_needs_the_link_with_the_key(self):
        handler = chat_server.make_handler(self.state, None, [], "the-key")

        def welcome(addr, query=None, **headers):
            h = handler.__new__(handler)
            h.client_address, h.headers = (addr, 1), headers
            return h._welcome(query or {})
        self.assertFalse(welcome("192.168.1.7", Host="192.168.1.2:8765"))
        self.assertFalse(welcome("192.168.1.7", {"key": ["wrong"]}))
        self.assertTrue(welcome("192.168.1.7", {"key": ["the-key"]}))
        self.assertTrue(welcome("192.168.1.7", Cookie="a=b; mnm_key=the-key"))
        self.assertTrue(welcome("127.0.0.1", Host="127.0.0.1:8765"))
