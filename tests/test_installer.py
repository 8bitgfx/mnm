"""bin/mnm.mjs: install, doctor and uninstall."""
import json
import os
import re
import shutil
import subprocess
import unittest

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
        self.assertNotIn("=failed", doc, "every script the skill needs can start")
        self.assertIn("Claude Code enforcement: guard hooks on", doc)
        subprocess.run(node + ["uninstall", "--agent", "claude-code"], capture_output=True, text=True, env=env, timeout=120)
        cfg = json.loads((home / ".claude" / "settings.json").read_text(encoding="utf-8"))
        cmds = [h["command"] for ev in cfg["hooks"].values() for g in ev for h in g["hooks"]]
        self.assertEqual(cmds, ["echo mine"])

    @unittest.skipUnless(shutil.which("sh"), "needs a POSIX shell")
    def test_scoped_hook_runs_only_inside_an_mnm_project(self):
        src = (REPO_ROOT / "bin" / "mnm.mjs").read_text(encoding="utf-8")
        gate = re.search(r"const SCOPE_GATE = `(.*)`;", src).group(1).replace("\\$", "$")
        script = self.root / "hook.sh"
        script.write_text(gate + ' "echo" "guard ran"\n', encoding="utf-8", newline="\n")
        deep, other = self.proj / "a" / "b", self.root / "other"
        for d in (deep, other):
            d.mkdir(parents=True)
        run = lambda cwd: subprocess.run([shutil.which("sh"), script.as_posix()], capture_output=True, text=True, cwd=str(cwd), timeout=60)
        self.assertEqual(run(deep).stdout.strip(), "guard ran")
        os.rename(self.state / "project.json", self.state / "memory.jsonl")  # the guard counts this as a project too
        self.assertEqual(run(deep).stdout.strip(), "guard ran")
        out = run(other)
        self.assertEqual((out.returncode, out.stdout), (0, ""))
