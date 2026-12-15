"""mcp_server.py: the tools an agent calls, over the real protocol."""
import json
import re
import subprocess
import sys

from helpers import SCRIPTS_DIR, McpClient, ProjectTestCase


class TestMcpServer(ProjectTestCase):
    def test_mcp_server_protocol_models_and_council(self):
        self.cfg.write_text(json.dumps({"viewer": "off"}), encoding="utf-8")  # no panel: the host's form asks
        with McpClient(self.proj, dict(self.env, MNM_PROJECT_DIR=str(self.proj))) as mcp:
            init = mcp.initialize(elicitation={})
            self.assertEqual(init["result"]["serverInfo"]["name"], "mnm")
            mcp.send({"method": "notifications/initialized"})
            names = {t["name"] for t in mcp.request("tools/list")["result"]["tools"]}
            self.assertTrue({"mnm_start", "mnm_council", "mnm_wait", "mnm_check"} <= names)

            # No models: the server asks the USER through the host's form.
            ask = mcp.request("tools/call", name="mnm_start", arguments={"goal": "speed up parser", "mode": "investigate", "domains": ["perf"]})
            self.assertEqual(ask["method"], "elicitation/create")
            mcp.send({"id": ask["id"], "result": {"action": "accept", "content": {"frontier": "codex:gpt-test", "viewer": "off"}}})
            started = mcp.recv()
            self.assertFalse(started["result"]["isError"], started)
            self.assertIn("codex:gpt-test", started["result"]["content"][0]["text"])
            self.assertTrue(json.loads(self.cfg.read_text(encoding="utf-8"))["models_confirmed_by_user"])

            _, text = mcp.call("mnm_council", stage="gate", subject="profile says loop is 40%")
            job = re.search(r"Council (c_\w+)", text).group(1)
            _, text = mcp.call("mnm_wait", job=job, timeout_s=90)
            res = json.loads(text)
            self.assertEqual(res["status"], "done")
            self.assertEqual(set(res["roles"]), {"scout", "reviewer", "questioner"})

    def test_mcp_memory_records_as_the_builder(self):
        code = ("import sys; sys.path.insert(0, sys.argv[1]); import mcp_server; s = mcp_server.Server(); "
                "print(s.t_memory({'args': ['add', '--kind', 'discovery', '--who', 'scout', '--text', 'x']}))"
                "; print(s.t_memory({'args': ['add', '--kind', 'discovery', '--who=lean', '--text', 'y']}))")
        r = subprocess.run([sys.executable, "-c", code, str(SCRIPTS_DIR)], capture_output=True, text=True, cwd=str(self.proj),
                           env=dict(self.env, MNM_PROJECT_DIR=str(self.proj)), stdin=subprocess.DEVNULL)
        self.assertEqual([json.loads(x)["who"] for x in r.stdout.splitlines()], ["builder", "builder"], r.stderr)
