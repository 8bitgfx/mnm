"""bin/mnm.mjs: install, doctor and uninstall."""
import json
import subprocess

from helpers import REPO_ROOT, ProjectTestCase


class TestInstaller(ProjectTestCase):
    def test_installer_adds_and_removes_guard_hooks_without_touching_user_hooks(self):
        home = self.root / "home"
        (home / ".claude").mkdir(parents=True)
        user_hook = {"matcher": "Bash", "hooks": [{"type": "command", "command": "echo mine"}]}
        (home / ".claude" / "settings.json").write_text(json.dumps({"theme": "dark", "hooks": {"PreToolUse": [user_hook]}}), encoding="utf-8")
        env = dict(self.env, HOME=str(home), USERPROFILE=str(home), MNM_SKIP_MCP_REGISTER="1")
        node = ["node", str(REPO_ROOT / "bin" / "mnm.mjs")]
        for _ in range(2):  # idempotent
            r = subprocess.run(node + ["install", "--agent", "claude-code"], capture_output=True, text=True, env=env, timeout=120)
            self.assertEqual(r.returncode, 0, r.stderr)
        cfg = json.loads((home / ".claude" / "settings.json").read_text(encoding="utf-8"))
        self.assertEqual(cfg["theme"], "dark")
        cmds = [h["command"] for ev in cfg["hooks"].values() for g in ev for h in g["hooks"]]
        self.assertIn("echo mine", cmds)
        self.assertEqual(sum("guard.py" in c for c in cmds), len(cfg["hooks"]), "one guard hook per event")
        self.assertEqual(set(cfg["hooks"]) - {"SessionStart"}, {"PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop"})
        doc = subprocess.run(node + ["doctor"], capture_output=True, text=True, env=env, timeout=120).stdout
        self.assertNotIn("=failed", doc.stdout, "every script the skill needs can start")
        self.assertIn("Claude Code enforcement: guard hooks on", doc)
        subprocess.run(node + ["uninstall", "--agent", "claude-code"], capture_output=True, text=True, env=env, timeout=120)
        cfg = json.loads((home / ".claude" / "settings.json").read_text(encoding="utf-8"))
        cmds = [h["command"] for ev in cfg["hooks"].values() for g in ev for h in g["hooks"]]
        self.assertEqual(cmds, ["echo mine"])
