"""The panel's web page, kept as separate files in panel/ and served as one self-contained page.

Edit panel/index.html, panel/panel.css and panel/panel.js. The two tags in index.html that name the other
files are replaced by the files' contents. Python 3.9+ stdlib only.
"""

import hashlib
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
PANEL_DIR = SCRIPTS_DIR / "panel"
PAGE_FILES = (PANEL_DIR / "index.html", PANEL_DIR / "panel.css", PANEL_DIR / "panel.js")
# tag in index.html -> (opening tag, file, closing tag) in the served page
INLINED = {
    '<link rel="stylesheet" href="panel.css" />': ("<style>\n", "panel.css", "</style>"),
    '<script src="panel.js"></script>': ("<script>\n", "panel.js", "</script>"),
}


def _read(path: Path) -> str:
    """UTF-8 text with LF line ends, whatever git checked out (read_text turns CRLF into LF on every system)."""
    return path.read_text(encoding="utf-8")


def load_page() -> str:
    page = _read(PANEL_DIR / "index.html")
    for tag, (opening, name, closing) in INLINED.items():
        before, found, after = page.partition(tag)
        if not found:
            raise ValueError(f"panel/index.html must contain {tag}")
        page = before + opening + _read(PANEL_DIR / name) + closing + after
    return page


def build_id() -> str:
    """Fingerprint of the panel code and its page, so an outdated panel left running is replaced, not kept."""
    h = hashlib.sha1()
    for path in (SCRIPTS_DIR / "chat_server.py", Path(__file__).resolve()) + PAGE_FILES:
        h.update(path.read_bytes())
    return h.hexdigest()[:12]
