"""Rules that the source of every script must keep."""
import ast
import unittest

from helpers import COUNCIL, SCRIPTS_DIR


class TestSubprocessCalls(unittest.TestCase):
    def test_every_subprocess_hides_its_console_window(self):
        # Regression: the detached council worker had no console, so on Windows every reviewer
        # CLI and helper script it started opened an empty visible console window.
        for f in sorted(SCRIPTS_DIR.glob("*.py")):
            for node in ast.walk(ast.parse(f.read_text(encoding="utf-8"))):
                if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                        and node.func.attr in ("run", "Popen") and getattr(node.func.value, "id", "") == "subprocess"):
                    hidden = any(k.arg is None and getattr(k.value, "id", "") == "NO_WINDOW" for k in node.keywords) \
                        or any(k.arg is None and getattr(k.value, "id", "") in ("kw", "popen_kwargs") for k in node.keywords)
                    self.assertTrue(hidden, f"{f.name}:{node.lineno} starts a subprocess without NO_WINDOW")
        src = COUNCIL.read_text(encoding="utf-8")
        self.assertNotIn("0x00000008", src)  # DETACHED_PROCESS gives children their own windows

    def test_git_lookup_never_inherits_the_mcp_pipe(self):
        # Regression: git inherited the MCP server's stdin and hung every mnm_start on Windows.
        for name in ("ledger.py", "packet.py"):
            src = (SCRIPTS_DIR / name).read_text(encoding="utf-8")
            self.assertIn("DEVNULL", src[src.index('"git"') - 400:src.index('"git"') + 200], name)
            ast.parse(src)
