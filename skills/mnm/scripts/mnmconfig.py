"""MnM user config (~/.mnm/config.json): which models run the team, and on which CLI.

Every entry point that needs reviewers calls `require_models()`. It refuses to continue
until the user has named models, so an agent cannot quietly pick for them.
Python 3.9+ stdlib only.
"""

import json
import os
import re
import shutil
from pathlib import Path
from typing import Dict, List, Optional, Tuple

def config_path() -> Path:
    """Read on every use, so a process that sets MNM_CONFIG after importing this module still gets it."""
    return Path(os.environ.get("MNM_CONFIG") or Path.home() / ".mnm" / "config.json")


def __getattr__(name: str):  # mnmconfig.CONFIG_PATH stays available, but is never stale
    if name == "CONFIG_PATH":
        return config_path()
    raise AttributeError(name)

# Which family a model belongs to, and the CLI that runs it non-interactively.
FAMILIES = (
    ("anthropic", "claude", re.compile(r"claude|opus|sonnet|haiku|fable", re.I)),
    ("openai", "codex", re.compile(r"^(gpt|o\d|codex)|openai", re.I)),
    ("google", "gemini", re.compile(r"gemini", re.I)),
)
CLIENT_FAMILY = {"claude": "anthropic", "codex": "openai", "gemini": "google"}

NEEDS_USER = (
    "MNM_NEEDS_USER: MnM does not know which models to use. Ask the user, in one message: "
    "\"Which models should MnM's reviewers use, best first? Installed CLIs: {clis}.\" "
    "Then call mnm_setup (or run `npx -y github:8bitgfx/mnm setup --frontier \"<their answer>\"`) "
    "with their exact answer. Do not choose for them."
)


def load() -> dict:
    try:
        return json.loads(config_path().read_text(encoding="utf-8"))
    except Exception:
        return {}


def save(cfg: dict) -> None:
    path = config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")


def installed_clis() -> List[str]:
    if os.environ.get("MNM_COUNCIL_FAKE"):  # tests: a script plays every model, so every CLI counts as installed
        return ["claude", "codex", "gemini"]
    return [c for c in ("claude", "codex", "gemini") if shutil.which(c)]


def models_chosen(cfg: Optional[dict] = None) -> bool:
    cfg = load() if cfg is None else cfg
    return bool((cfg.get("models") or {}).get("frontier"))


def needs_user_message() -> str:
    return NEEDS_USER.format(clis=", ".join(installed_clis()) or "none found")


def parse_model(spec: str) -> Tuple[str, str, str]:
    """'codex:gpt-6-luna' or 'gpt-6-luna' -> (family, cli, model). model 'default' = CLI default."""
    spec = spec.strip()
    if ":" in spec and spec.split(":", 1)[0] in CLIENT_FAMILY:
        cli, model = spec.split(":", 1)
        return CLIENT_FAMILY[cli], cli, model
    for family, cli, pat in FAMILIES:
        if pat.search(spec):
            return family, cli, spec
    raise ValueError(f"Can't tell which CLI runs '{spec}'. Write it as claude:<model>, codex:<model> or gemini:<model>.")


def pick_reviewer(builder_family: Optional[str], cfg: Optional[dict] = None) -> Dict[str, str]:
    """The model for the Reviewer and Socratic Questioner: the user's first frontier model whose CLI is
    installed, from another family than the Builder when routing is cross-family."""
    cfg = load() if cfg is None else cfg
    frontier = (cfg.get("models") or {}).get("frontier") or []
    if not frontier:
        raise LookupError(needs_user_message())
    have = set(installed_clis())
    usable = []
    for spec in frontier:
        try:
            fam, cli, model = parse_model(spec)
        except ValueError:
            continue
        if cli in have:
            usable.append({"family": fam, "cli": cli, "model": model, "spec": spec})
    if not usable:
        raise LookupError(f"None of the configured models ({', '.join(frontier)}) has its CLI installed "
                          f"(installed: {', '.join(have) or 'none'}). Ask the user which to use.")
    if cfg.get("routing", "cross-family") == "cross-family" and builder_family:
        other = [u for u in usable if u["family"] != builder_family]
        if other:
            return dict(other[0], cross_family="yes")
        return dict(usable[0], cross_family="no (no other family installed)")
    return dict(usable[0], cross_family="not requested")


def pick_scout(builder_family: Optional[str], cfg: Optional[dict] = None) -> Dict[str, str]:
    """Scout runs on a frontier model too; a cheap one only if the user listed cheap models."""
    return pick_reviewer(builder_family, cfg)
