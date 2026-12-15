"""sessions.py: every chat is its own session."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from helpers import FAKE_MODEL, SCRIPTS_DIR, read_jsonl

import chat_server
import council
import sessions


class TestSessions(unittest.TestCase):
    def test_each_chat_gets_its_own_session_and_the_panel_shows_one_at_a_time(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            proj = Path(tmp) / "proj"
            proj.mkdir()
            cfg = Path(tmp) / "config.json"
            cfg.write_text(json.dumps({"viewer": "off", "models": {"frontier": ["codex:gpt-test"]}}), encoding="utf-8")
            env = dict(os.environ, MNM_CONFIG=str(cfg), MNM_PROJECT_DIR=str(proj), MNM_COUNCIL_FAKE=str(FAKE_MODEL))
            env.pop("MNM_SESSION", None)
            code = r"""
import json, os, sys
sys.path.insert(0, sys.argv[1])
import mcp_server
srv = mcp_server.Server()
out = [srv.t_start({"goal": "make the parser 2x faster", "mode": "investigate"})]
st = srv.state()
import subprocess
subprocess.run([sys.executable, os.path.join(sys.argv[1], "chat.py"), "post", "--dir", str(st), "--who", "builder", "--text", "first try"], check=True)
out.append(srv.t_start({"goal": "make the parser 2x faster on real logs", "mode": "investigate"}))
out.append(srv.t_start({"goal": "retry with a new idea", "mode": "investigate", "session": "new"}))
print(json.dumps({"out": out, "sid": srv.session}))
"""
            runs = []
            for _ in range(2):  # two chats = two MCP server processes
                r = subprocess.run([sys.executable, "-c", code, str(SCRIPTS_DIR)], capture_output=True, text=True, env=env, cwd=str(proj))
                self.assertEqual(r.returncode, 0, r.stderr[-2000:])
                runs.append(json.loads(r.stdout.strip().splitlines()[-1]))
            first = runs[0]["out"]
            self.assertIn("New session", first[0])
            self.assertIn("Continuing session", first[1], "a second mnm_start in the same chat keeps the session")
            self.assertIn("New session", first[2], "session=new starts a fresh try")
            self.assertIn("New session", runs[1]["out"][0], "a new chat starts a new session")
            st = proj / ".mnm"
            ss = sessions.all_sessions(st)
            self.assertEqual(len(ss), 4)
            self.assertEqual(ss[0]["goals"], ["make the parser 2x faster", "make the parser 2x faster on real logs"])
            self.assertEqual(ss[1]["goals"], ["retry with a new idea"])
            msgs = read_jsonl(st / "messages.jsonl")
            self.assertTrue(all(m.get("session") for m in msgs), "every message is tagged with its session")
            latest = chat_server.read_state(st, None)
            self.assertEqual(latest["session"], ss[-1]["id"])
            self.assertTrue(all(m["session"] == ss[-1]["id"] for m in latest["messages"]))
            self.assertEqual(len(latest["sessions"]), 4)
            older = chat_server.read_state(st, None, ss[0]["id"])
            self.assertIn("first try", [m["text"] for m in older["messages"]])
            self.assertNotIn("first try", [m["text"] for m in latest["messages"]])
            self.assertEqual(chat_server.read_state(st, None, "earlier")["messages"], [])
            rec = {"goals": ["retry with a new idea"]}
            self.assertEqual(council._goals(st, rec), "1. retry with a new idea", "the Referee judges against the session's goal")
