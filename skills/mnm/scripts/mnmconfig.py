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

import jsonl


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
CLIS = ("claude", "codex", "gemini", "opencode")

# OpenCode runs many providers' models ("opencode:<provider>/<model>"). Its family comes from the model name,
# so cross-family routing still keeps a checker away from the Builder's family.
MODEL_FAMILIES = (
    ("anthropic", re.compile(r"claude|opus|sonnet|haiku|fable", re.I)),
    ("openai", re.compile(r"(^|/)(gpt|o\d|codex)|openai", re.I)),
    ("google", re.compile(r"gemini|gemma", re.I)),
    ("deepseek", re.compile(r"deepseek", re.I)),
    ("qwen", re.compile(r"qwen", re.I)),
    ("zhipu", re.compile(r"glm|zhipu", re.I)),
    ("moonshot", re.compile(r"kimi|moonshot", re.I)),
    ("minimax", re.compile(r"minimax", re.I)),
    ("mistral", re.compile(r"mistral|codestral|devstral", re.I)),
    ("meta", re.compile(r"llama", re.I)),
    ("xai", re.compile(r"grok", re.I)),
)

# Roles that may run on a cheap model when the user listed cheap models AND allowed the role (cheap_roles).
# Reviewer, Socratic Questioner and Referee never do: a weak checker is worse than none.
CHEAP_OK = ("scout",)

NEEDS_USER = (
    "MNM_NEEDS_USER: MnM does not know which models to use. Ask the user, in one message: "
    "\"Which models should MnM's reviewers use, best first? Installed CLIs: {clis}.\" "
    "Then call mnm_setup (or run `npx -y github:8bitgfx/mnm setup --frontier \"<their answer>\"`) "
    "with their exact answer. They can also pick them in the MnM panel in T3 Code: Settings, Every run, Models per role, Reviewers, then 'Use these for research too' if it is there. Do not choose for them. If they are away, work on without councils: run the checks, "
    "call every result UNREVIEWED in your reply, and ask again when they are back."
)


def load() -> dict:
    try:
        cfg = json.loads(config_path().read_text(encoding="utf-8-sig"))  # Notepad and PowerShell put a mark in front
    except Exception:
        return {}
    return cfg if isinstance(cfg, dict) else {}


def save(cfg: dict) -> None:
    path = config_path()
    try:
        readable = isinstance(json.loads(path.read_text(encoding="utf-8-sig")), dict)
    except FileNotFoundError:
        readable = True
    except ValueError:
        readable = False
    if not readable:  # a typo made load() see no settings; keep the user's own text beside the new file
        shutil.copy2(path, path.with_name(path.name + ".broken"))
    jsonl.write_json(path, cfg)


def installed_clis() -> List[str]:
    if os.environ.get("MNM_COUNCIL_FAKE"):  # tests: a script plays every model, so every CLI counts as installed
        return list(CLIS) + ["cmd"]
    have = [c for c in CLIS if shutil.which(c)]
    return have + (["cmd"] if (load().get("models") or {}).get("commands") else [])


def command(name: str) -> dict:
    """A model run by a command the user configured: models.commands.<name> = {"argv": [...], "family": "..."}.
    The command reads the prompt on stdin and prints the reply. Lets any router or local server act as a model.
    MnM can't make it read-only, so only the user may write this setting: no MnM tool does."""
    cmds = (load().get("models") or {}).get("commands")
    spec = cmds.get(name) if isinstance(cmds, dict) else None
    argv = spec.get("argv") if isinstance(spec, dict) else None
    if not isinstance(argv, list) or not argv or not all(isinstance(x, str) for x in argv):
        raise ValueError(f"No command '{name}' with an argv list of strings in models.commands of {config_path()}.")
    return spec


def frontier_models(cfg: Optional[dict] = None) -> List[str]:
    """The user's reviewer models, best first: named for this skill, or else picked as Reviewers in the swarm's
    Settings. Only a pick the user made counts, never the swarm's defaults. Patterns (*astra*) name no model."""
    cfg = load() if cfg is None else cfg
    own = (cfg.get("models") or {}).get("frontier")
    if own:
        return list(own)
    try:
        picked = json.loads((config_path().parent / "swarm.json").read_text(encoding="utf-8-sig"))["roles"]["reviewer"]
    except Exception:
        return []
    return [m for m in picked if isinstance(m, str) and m and "*" not in m] if isinstance(picked, list) else []


def models_chosen(cfg: Optional[dict] = None) -> bool:
    return bool(frontier_models(cfg))


def needs_user_message() -> str:
    return NEEDS_USER.format(clis=", ".join(installed_clis()) or "none found")


def model_family(model: str) -> str:
    for family, pat in MODEL_FAMILIES:
        if pat.search(model):
            return family
    return "other"


def parse_model(spec: str) -> Tuple[str, str, str]:
    """'codex:gpt-6-luna' or 'gpt-6-luna' -> (family, cli, model). model 'default' = CLI default.
    'opencode:<provider>/<model>' runs through the OpenCode CLI; its family comes from the model name."""
    spec = spec.strip()
    if spec.startswith("cmd:"):
        name = spec.split(":", 1)[1]
        return command(name).get("family") or model_family(name), "cmd", name
    if spec.startswith("opencode:"):
        model = spec.split(":", 1)[1]
        if "/" not in model:
            raise ValueError(f"Write OpenCode models as opencode:<provider>/<model>, not '{spec}'.")
        return model_family(model), "opencode", model
    if ":" in spec and spec.split(":", 1)[0] in CLIENT_FAMILY:
        cli, model = spec.split(":", 1)
        return CLIENT_FAMILY[cli], cli, model
    if "/" in spec:  # how T3 Code and the swarm's Settings name OpenCode's models, such as opencode/deepseek-v9
        return model_family(spec), "opencode", spec
    for family, cli, pat in FAMILIES:
        if pat.search(spec):
            return family, cli, spec
    raise ValueError(f"Can't tell which CLI runs '{spec}'. Write it as claude:<model>, codex:<model>, gemini:<model> "
                     "or opencode:<provider>/<model>.")


def _usable(specs: List[str]) -> List[Dict[str, str]]:
    have = set(installed_clis())
    out = []
    for spec in specs:
        try:
            fam, cli, model = parse_model(spec)
        except ValueError:
            continue
        if cli in have:
            out.append({"family": fam, "cli": cli, "model": model, "spec": spec})
    return out


def pick_reviewer(builder_family: Optional[str], cfg: Optional[dict] = None) -> Dict[str, str]:
    """The model for the Reviewer and Socratic Questioner: the user's first frontier model whose CLI is
    installed, from another family than the Builder when routing is cross-family."""
    cfg = load() if cfg is None else cfg
    frontier = frontier_models(cfg)
    if not frontier:
        raise LookupError(needs_user_message())
    usable = _usable(frontier)
    if not usable:
        raise LookupError(f"None of the configured models ({', '.join(frontier)}) has its CLI installed "
                          f"(installed: {', '.join(installed_clis()) or 'none'}). Ask the user which to use.")
    if cfg.get("routing", "cross-family") == "cross-family" and builder_family:
        other = [u for u in usable if u["family"] != builder_family]
        if other:
            return dict(other[0], cross_family="yes", tier="frontier")
        return dict(usable[0], cross_family="no (no other family installed)", tier="frontier")
    return dict(usable[0], cross_family="not requested", tier="frontier")


def pick_role(role: str, builder_family: Optional[str], cfg: Optional[dict] = None) -> Dict[str, str]:
    """The model for one council role. A role runs on the user's cheap models only when the role is in
    CHEAP_OK, the user listed it in cheap_roles and a cheap model's CLI is installed; otherwise frontier."""
    cfg = load() if cfg is None else cfg
    frontier = pick_reviewer(builder_family, cfg)  # also enforces that the user chose models
    if role in CHEAP_OK and role in (cfg.get("cheap_roles") or []):
        cheap = _usable((cfg.get("models") or {}).get("cheap") or [])
        if cheap:
            return dict(cheap[0], cross_family="n/a (cheap bulk role)", tier="cheap")
    return frontier
