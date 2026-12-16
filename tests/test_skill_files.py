"""The skill's Markdown: size budgets, required files and links."""
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from helpers import REPO_ROOT, SKILL_DIR


class TestSkillFiles(unittest.TestCase):
    def test_progressive_disclosure_and_budgets(self):
        skill_md = SKILL_DIR / "SKILL.md"
        self.assertTrue(skill_md.exists())
        # Count content, not line endings: autocrlf checkouts add a byte per line.
        size = lambda f: len(f.read_bytes().replace(b"\r\n", b"\n"))
        self.assertLess(size(skill_md), 5500, "SKILL.md should remain a router, not a manual (<5.5 KB)")

        for role in ("scout.md", "reviewer.md", "questioner.md", "referee.md"):
            p = SKILL_DIR / "agents" / role
            self.assertTrue(p.exists(), f"Missing agent role file {p}")
            self.assertLess(size(p), 4000 if role == "questioner.md" else 3600, f"Agent prompt {role} exceeded lean budget")
            self.assertIn("Do only your own role.", p.read_text(encoding="utf-8"))
        self.assertFalse((SKILL_DIR / "agents" / "watchdog.md").exists(), "Watchdog must remain 0-token only")

        # No leftover persona names
        pat = re.compile(r"zuck|euler|einstein|gordon|ramsay|socrates|karen", re.I)
        for p in SKILL_DIR.rglob("*"):
            if not p.is_file() or p.suffix in (".pyc", ".png") or "__pycache__" in p.parts:
                continue
            # ledger.read_rows still accepts the pre-2.2 column name `karen_alarm`
            text = p.read_text(encoding="utf-8").replace("karen_alarm", "")
            self.assertIsNone(pat.search(text), f"Leftover persona name in {p}")

        for proto in ("consult.md", "appraise.md", "iteration-loop.md", "pre-ship.md", "long-runs.md"):
            p = SKILL_DIR / "protocols" / proto
            self.assertTrue(p.exists(), f"Missing protocol file {p}")
        for domain in ("ml", "math", "perf", "science"):
            p = SKILL_DIR / "domains" / domain / "DOMAIN.md"
            self.assertTrue(p.exists(), f"Missing domain pack {p}")

        # Every relative link in the skill resolves (files moved into domains/ must not break links).
        link = re.compile(r"\]\((\.{1,2}/[^)#\s]+)")
        for md in SKILL_DIR.rglob("*.md"):
            for target in link.findall(md.read_text(encoding="utf-8")):
                self.assertTrue((md.parent / target).exists(), f"Broken link {target} in {md}")
            text = md.read_text(encoding="utf-8")
            self.assertIsNone(re.search(r"\bwake the\b|SKILL\.md#startup|Config step 0|Startup below", text, re.I), f"{md}: reviews go through mnm_council")

    def test_bump_raises_the_version_in_every_place_or_in_none(self):
        files = ["package.json", ".claude-plugin/plugin.json", "skills/mnm/scripts/mcp_server.py", "README.md"]
        with tempfile.TemporaryDirectory() as tmp:
            for f in files + ["bin/bump.mjs"]:
                (Path(tmp) / f).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(REPO_ROOT / f, Path(tmp) / f)
            old = json.loads((Path(tmp) / "package.json").read_text(encoding="utf-8"))["version"]
            major, minor, _ = old.split(".")
            new = f"{major}.{int(minor) + 1}.0"
            subprocess.run(["node", str(Path(tmp) / "bin/bump.mjs"), "minor"], check=True, capture_output=True)
            for f in files:
                self.assertIn(new, (Path(tmp) / f).read_text(encoding="utf-8"), f)
            (Path(tmp) / "README.md").write_text("no number", encoding="utf-8")
            self.assertNotEqual(subprocess.run(["node", str(Path(tmp) / "bin/bump.mjs")], capture_output=True).returncode, 0)
            self.assertIn(new, (Path(tmp) / "package.json").read_text(encoding="utf-8"))

    def test_one_version_everywhere(self):
        version = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["version"]
        self.assertEqual(json.loads((REPO_ROOT / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))["version"], version)
        self.assertIn(f'VERSION = "{version}"', (SKILL_DIR / "scripts/mcp_server.py").read_text(encoding="utf-8"))
        self.assertIn(f"badge/version-{version}-", (REPO_ROOT / "README.md").read_text(encoding="utf-8"))

    def test_the_map_names_every_file_and_links_work(self):
        """docs/ARCHITECTURE.md is only useful while it is complete."""
        text = (REPO_ROOT / "docs/ARCHITECTURE.md").read_text(encoding="utf-8")
        for p in [*(SKILL_DIR / "scripts").glob("*.py"), *(REPO_ROOT / "swarm/mnm").glob("*.mjs")]:
            self.assertRegex(text, rf"`{p.stem}(`|\.)", f"{p.name} is missing in docs/ARCHITECTURE.md")
        for md in [REPO_ROOT / "README.md", REPO_ROOT / "AGENTS.md", *(REPO_ROOT / "docs").glob("*.md")]:
            for target in re.findall(r"\]\((?!https?:|#)([^)#\s]+)", md.read_text(encoding="utf-8")):
                self.assertTrue((md.parent / target).exists(), f"Broken link {target} in {md.name}")
