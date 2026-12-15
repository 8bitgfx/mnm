"""asks.py: questions only the user can answer."""
import json
import os
from unittest import mock

from helpers import ASKS, CHAT, McpClient, ProjectTestCase, run_json

import asks
import chat_server
import vault


class TestAsks(ProjectTestCase):
    def test_multi_select_keeps_picks_and_own_answer(self):
        st = self.state
        with self.assertRaises(ValueError):
            asks.create(st, "multi", "Which?")  # needs options
        a = asks.create(st, "multi", "Which should the PR include?", ["Code (recommended)", "Docs", "Tests"])
        with self.assertRaises(ValueError):
            asks.answer(st, a["id"], [], "")
        rec = asks.answer(st, a["id"], ["Code (recommended)", "Tests"], "and a changelog")
        self.assertEqual(rec["answer"]["values"], ["Code (recommended)", "Tests"])
        self.assertEqual(rec["answer"]["note"], "and a changelog")
        self.assertEqual(rec["answer"]["value"], "Code (recommended); Tests; and a changelog")
        b = asks.create(st, "multi", "Anything else?", ["A", "B"])
        self.assertEqual(asks.answer(st, b["id"], [], "only my own idea")["answer"]["values"], [])
        asked = run_json(ASKS, "ask", "--dir", str(st), "--kind", "multi", "--question", "q", "--options", "a, with comma|b")
        self.assertEqual(asked["options"], ["a, with comma", "b"])
        self.assertIn("multi", chat_server.HTML_PAGE.split("data-mpick")[0][-2000:])

    def test_user_answers_in_the_panel_models_confirm_and_secret(self):
        self.cfg.write_text(json.dumps({"viewer": "browser"}), encoding="utf-8")
        st = self.state
        env = dict(self.env, MNM_PROJECT_DIR=str(self.proj), MNM_ASK_WAIT_S="1", MNM_VAULT_BACKEND="file")
        self.addCleanup(self.py, CHAT, "stop", "--dir", str(st), check=False)  # mnm_start opens the panel

        def open_ask(kind):
            return [a for a in asks.load(st).values() if a["kind"] == kind and a["status"] == "open"][-1]

        # This process answers as the user, so it has to use the same config and vault.
        same_config = mock.patch.dict(os.environ, MNM_CONFIG=str(self.cfg), MNM_VAULT_BACKEND="file")
        with same_config, McpClient(self.proj, env) as mcp:
            mcp.initialize()
            # No models: the panel's picker asks; the agent is told to wait, not to choose.
            err, text = mcp.call("mnm_start", goal="speed up parser", mode="investigate")
            self.assertTrue(err)
            self.assertIn("MNM_WAITING_FOR_USER", text)
            a = open_ask("models")
            self.assertIn("codex", a["suggest"] if a["clis"] else {"codex": []})
            with self.assertRaises(ValueError):
                asks.answer(st, a["id"], {"frontier": []})
            asks.answer(st, a["id"], {"frontier": ["codex:gpt-test"], "routing": "cross-family"})
            err, text = mcp.call("mnm_start", goal="speed up parser", mode="investigate")
            self.assertFalse(err, text)
            cfg = json.loads(self.cfg.read_text(encoding="utf-8"))
            self.assertEqual(cfg["models"]["frontier"], ["codex:gpt-test"])
            self.assertTrue(cfg["models_confirmed_by_user"])

            _, text = mcp.call("mnm_ask", kind="confirm", question="Does this look good?")
            self.assertTrue(text.startswith("waiting"))
            a = open_ask("confirm")
            self.assertEqual(a["options"], ["Yes", "No"])
            asks.answer(st, a["id"], "Yes", "ship it")
            _, text = mcp.call("mnm_ask", ask_id=a["id"])
            self.assertEqual(json.loads(text), {"answer": "Yes", "note": "ship it", "from": a["id"]})

            mcp.call("mnm_ask", kind="secret", question="Paste your Hugging Face token", name="HF_TOKEN")
            a = open_ask("secret")
            asks.answer(st, a["id"], "hf_secret_value_123")
            _, text = mcp.call("mnm_ask", ask_id=a["id"])
            self.assertIn("Saved as HF_TOKEN", text)
            self.assertNotIn("hf_secret_value_123", text)
            self.assertEqual(vault.get("HF_TOKEN"), "hf_secret_value_123")
            for f in ("asks.json", "messages.jsonl", "user_inbox.jsonl"):
                self.assertNotIn("hf_secret_value_123", (st / f).read_text(encoding="utf-8"), f)
            out = self.guard("pretool", tool_name="Write", tool_input={"file_path": str(st / "asks.json")})
            self.assertIn("deny", out, "agents can't forge the user's answers")
