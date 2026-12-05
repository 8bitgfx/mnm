#!/usr/bin/env python3
"""MnM (Make No Mistake) local console: the team's chat and run ledger in one side panel.

Zero external dependencies. Serves one HTML page plus a small JSON API:
- GET  /api/state         messages, members, live agent telemetry, typing, ledger
- POST /api/user-message  a message from the user (lands in user_inbox.jsonl)
- POST /api/shutdown      stop the server (needs the session token)
Each sender is shown by role with its model provider's logo. Watchdog alarms are
posted by ledger.py and cost no tokens.
"""

import argparse
import json
import os
import re
import secrets
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from ledger import read_rows, select_champions

SKILL_DIR = SCRIPTS_DIR.parent
ROLES = ("builder", "scout", "reviewer", "questioner")

MEMBERS = {
    "builder": {
        "id": "builder",
        "name": "Builder",
        "role": "Writes the code, runs experiments, logs every run.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Running the next experiment",
    },
    "scout": {
        "id": "scout",
        "name": "Scout",
        "role": "Finds papers, repos and libraries that already solve the problem.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Searching prior art",
    },
    "reviewer": {
        "id": "reviewer",
        "name": "Reviewer",
        "role": "Reads code and math for leaks, unfair baselines and bugs.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Reviewing the latest checkpoint",
    },
    "questioner": {
        "id": "questioner",
        "name": "Questioner",
        "role": "Asks what a result actually proves. Never proposes fixes.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Questioning the latest claim",
    },
    "watchdog": {
        "id": "watchdog",
        "name": "Watchdog",
        "role": "Ledger alarms from ledger.py. No model, no tokens.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Checking every logged run",
    },
    "user": {
        "id": "user",
        "name": "You",
        "role": "Directs the team.",
        "default_model": "",
        "default_provider": "",
        "default_task": "",
    },
}

MENTION_RE = re.compile(r"@(" + "|".join(ROLES) + r")\b", re.I)

HTML_PAGE = r"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>MnM — Make No Mistake</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" crossorigin="anonymous" />
<script defer id="katexJs" src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js" crossorigin="anonymous"></script>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" />
<style>
  :root {
    --bg: #0e0f11;
    --raised: #131417;
    --overlay: #1a1b1f;
    --hover: rgba(255, 255, 255, 0.035);
    --active: rgba(255, 255, 255, 0.07);
    --text: #e8e9ec;
    --body: #cdd0d6;
    --muted: #8b8f98;
    --faint: #5f636b;
    --line: rgba(255, 255, 255, 0.07);
    --line-strong: rgba(255, 255, 255, 0.12);
    --accent: #5294ff;
    --accent-soft: rgba(82, 148, 255, 0.15);
    --good: #4cb782;
    --warn: #e2a63f;
    --bad: #eb5e55;
    --shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 1px 2px rgba(0, 0, 0, 0.3);
    --sans: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    --mono: "JetBrains Mono", ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace;
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
    --side-w: 360px;
    --c-key: #6aa5ff; --c-str: #7ccf9c; --c-num: #e8b05c; --c-fn: #e8e9ec;
  }
  [data-theme="light"] {
    --bg: #ffffff;
    --raised: #f7f7f8;
    --overlay: #ffffff;
    --hover: rgba(0, 0, 0, 0.03);
    --active: rgba(0, 0, 0, 0.06);
    --text: #17181b;
    --body: #34373d;
    --muted: #6a6e76;
    --faint: #9a9da4;
    --line: rgba(0, 0, 0, 0.075);
    --line-strong: rgba(0, 0, 0, 0.13);
    --accent: #1a5fc7;
    --accent-soft: rgba(26, 95, 199, 0.10);
    --good: #1d8a52;
    --warn: #a0680b;
    --bad: #c93a30;
    --shadow: 0 10px 30px rgba(15, 20, 30, 0.12), 0 1px 2px rgba(15, 20, 30, 0.08);
    --c-key: #1f5fc4; --c-str: #1f7a4a; --c-num: #9a5b00; --c-fn: #17181b;
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; height: 100%; overflow: hidden;
    font: 14px/1.5 var(--sans); font-feature-settings: "cv11";
    background: var(--bg); color: var(--text); -webkit-font-smoothing: antialiased;
  }
  ::selection { background: var(--accent-soft); }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  button { font: inherit; color: inherit; }
  svg { display: block; }
  .mono { font-family: var(--mono); font-size: 0.86em; letter-spacing: -0.01em; }
  .rule-keep { --rule: var(--good); }
  .rule-open { --rule: var(--warn); }
  .rule-revert { --rule: var(--bad); }
  .rule-none { --rule: var(--faint); }

  /* ---------- Shell ---------- */
  .app { display: flex; height: 100vh; height: 100dvh; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; }
  .col { width: 100%; max-width: 760px; margin: 0 auto; padding: 0 24px; }

  .top { flex-shrink: 0; height: 56px; display: flex; align-items: center; gap: 4px; padding: 0 10px 0 24px; border-bottom: 1px solid var(--line); }
  .ttl { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 10px; }
  .ttl h1 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ttl .sub { font-size: 12.5px; color: var(--muted); white-space: nowrap; }
  .hbtn, .icon {
    height: 32px; border: 0; border-radius: 8px; background: none; color: var(--muted); cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 8px; flex-shrink: 0;
    transition: background-color 0.12s ease, color 0.12s ease;
  }
  .hbtn { padding: 0 10px; font-size: 13px; }
  .icon { width: 32px; }
  .hbtn:hover, .icon:hover, .hbtn[aria-expanded="true"], .icon[aria-expanded="true"] { background: var(--active); color: var(--text); }
  .icon svg { width: 17px; height: 17px; }
  .icon[hidden], .hbtn[hidden] { display: none; }
  .best .num { color: var(--text); font-family: var(--mono); font-size: 12.5px; font-weight: 500; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--rule, var(--faint)); flex-shrink: 0; }
  .stack { padding-inline: 8px; }
  .stack .mini:first-child { margin-left: 0; }
  .mini { position: relative; width: 24px; height: 24px; margin-left: -6px; border-radius: 7px; display: grid; place-items: center; background: var(--raised); border: 2px solid var(--bg); color: var(--text); }
  .mini .logo, .mini .logo svg { width: 12px; height: 12px; }
  .mini.watch { color: var(--muted); }

  /* ---------- Feed ---------- */
  .feed { flex: 1; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 8px), transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 8px), transparent 100%); }
  .feed::-webkit-scrollbar, .side-body::-webkit-scrollbar { width: 10px; }
  .feed::-webkit-scrollbar-thumb, .side-body::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 5px; border: 3px solid transparent; background-clip: content-box; }
  .feed .col { padding-top: 16px; padding-bottom: 16px; }
  .feed .col > * + * { margin-top: 8px; }
  .divider { display: flex; align-items: center; gap: 12px; padding: 12px 0 6px; color: var(--faint); font-size: 12px; }
  .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: var(--line); }

  .msg { position: relative; display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; padding: 10px 12px; margin-inline: -12px; border-radius: 10px; transition: background-color 0.15s ease; }
  .msg:hover, .msg.show { background: var(--hover); }
  .msg.flash { background: var(--accent-soft); transition: background-color 0.6s ease; }
  .msg[class*="rule-"]::before, .event::before {
    content: ""; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 3px; background: var(--rule);
  }
  .tile { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: var(--raised); border: 1px solid var(--line); color: var(--text); }
  .tile.watch { color: var(--muted); }
  .tile.me { color: var(--accent); }
  .logo { width: 16px; height: 16px; display: grid; place-items: center; flex-shrink: 0; color: inherit; }
  .logo svg { width: 100%; height: 100%; }
  .logo.badge { border-radius: 4px; background: var(--line-strong); font: 600 10px/1 var(--mono); }
  .sig { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .role { padding: 0; border: 0; background: none; cursor: pointer; font-size: 14px; font-weight: 600; letter-spacing: -0.005em; }
  .role:hover { text-decoration: underline; text-underline-offset: 3px; }
  .model { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .run-ref { padding: 0; border: 0; background: none; cursor: pointer; color: var(--muted); font: 500 12px var(--mono); white-space: nowrap; }
  .run-ref:hover { color: var(--accent); }
  .sig time { margin-left: auto; padding-left: 8px; color: var(--faint); font-size: 12px; flex-shrink: 0; }

  .body { margin-top: 2px; color: var(--body); font-size: 15px; line-height: 1.6; max-width: 72ch; overflow-wrap: anywhere; }
  .body > :first-child { margin-top: 0; }
  .body p { margin: 0; }
  .body p + p, .body p + ul, .body ul + p, .body p + ol, .body ol + p, .body pre + p, .body p + pre { margin-top: 8px; }
  .body ul, .body ol { margin: 4px 0 0; padding-left: 20px; }
  .body li + li { margin-top: 2px; }
  .body li::marker { color: var(--faint); }
  .body strong { color: var(--text); font-weight: 600; }
  .body em { font-style: italic; }
  .body h4 { margin: 14px 0 2px; color: var(--text); font-size: 14.5px; font-weight: 600; }
  .body h4.h1 { font-size: 16px; }
  .body a { color: var(--accent); text-underline-offset: 3px; }
  .body code { font-family: var(--mono); font-size: 0.84em; color: var(--text); background: var(--active); border-radius: 4px; padding: 1px 4px; }
  .codeblock { margin-top: 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--raised); overflow: hidden; }
  .code-h { display: flex; align-items: center; justify-content: space-between; height: 32px; padding: 0 4px 0 12px; border-bottom: 1px solid var(--line); font: 12px var(--mono); color: var(--muted); }
  .copy { height: 24px; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; font: 12px var(--sans); }
  .copy:hover { background: var(--active); color: var(--text); }
  .body pre { margin: 0; padding: 12px; overflow-x: auto; }
  .hk { color: var(--c-key); } .hs { color: var(--c-str); } .hn { color: var(--c-num); } .hc { color: var(--faint); font-style: italic; } .hf { color: var(--c-fn); }
  .body pre code { font-size: 13px; white-space: pre; background: none; padding: 0; }
  .body blockquote { margin: 8px 0 0; padding-left: 12px; border-left: 2px solid var(--line-strong); color: var(--muted); }
  .body hr { margin: 12px 0; border: 0; border-top: 1px solid var(--line); }
  .body .table { margin-top: 8px; overflow-x: auto; }
  .body table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .body th { text-align: left; font-weight: 500; color: var(--muted); }
  .body th, .body td { padding: 6px 16px 6px 0; border-bottom: 1px solid var(--line); white-space: nowrap; }
  .body tr:last-child td { border-bottom: 0; }
  .math-block { margin-top: 8px; overflow-x: auto; overflow-y: hidden; }
  .katex { font-size: 1.05em; }
  .mention { color: var(--accent); font-weight: 500; cursor: pointer; }
  .quote { margin: 2px 0 4px; color: var(--muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Hover toolbar: per-message actions, out of the way until wanted. */
  .tools {
    position: absolute; top: -8px; right: 8px; z-index: 2; display: flex; gap: 2px; padding: 3px;
    background: var(--overlay); border: 1px solid var(--line-strong); border-radius: 10px; box-shadow: var(--shadow);
    opacity: 0; transform: translateY(4px); pointer-events: none; transition: opacity 0.14s ease, transform 0.14s var(--ease);
  }
  .msg:hover .tools, .msg:focus-within .tools, .msg.show .tools { opacity: 1; transform: none; pointer-events: auto; }
  .sig time { transition: opacity 0.14s ease; }
  .msg:hover .sig time, .msg:focus-within .sig time, .msg.show .sig time { opacity: 0; }
  .tb { width: 30px; height: 28px; border: 0; border-radius: 7px; background: none; color: var(--muted); cursor: pointer; display: grid; place-items: center; }
  .tb:hover { background: var(--active); color: var(--text); }
  .tb svg { width: 15px; height: 15px; }

  .msg.me { grid-template-columns: minmax(0, 1fr); justify-items: end; gap: 4px; }
  .msg.me:hover { background: none; }
  .bubble { max-width: min(80%, 540px); padding: 8px 12px; border-radius: 14px 14px 4px 14px; background: var(--active); }
  .bubble .body { margin: 0; color: var(--text); }
  .me-meta { margin-top: 0; color: var(--faint); font-size: 11.5px; }

  /* Watchdog events: one quiet line, expands to the alarms. */
  .event { position: relative; margin-inline: -12px; border-radius: 10px; }
  .ev-line { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 0; border-radius: 10px; background: none; cursor: pointer; text-align: left; color: var(--muted); font-size: 14px; }
  .ev-line:hover { background: var(--hover); color: var(--text); }
  .ev-ic { width: 32px; display: grid; place-items: center; color: var(--muted); flex-shrink: 0; }
  .ev-ic svg { width: 15px; height: 15px; }
  .ev-text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ev-text b { color: var(--text); font-weight: 500; }
  .chev { width: 14px; height: 14px; transition: transform 0.2s var(--ease); }
  .event.open .chev { transform: rotate(90deg); }
  .ev-line time { color: var(--faint); font-size: 11.5px; }
  .ev-body { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 0.22s var(--ease); }
  .event.open .ev-body { grid-template-rows: 1fr; }
  .ev-body > div { overflow: hidden; padding: 0 12px 0 56px; }
  .ev-body .body { margin: 0 0 10px; font-size: 13.5px; }
  .ev-body code { color: var(--text); background: none; padding: 0; }

  .empty { padding: 15vh 0 0; text-align: center; }
  .empty h2 { margin: 0; font-size: 16px; font-weight: 600; }
  .empty p { margin: 6px 0 20px; color: var(--muted); }
  .suggest { display: grid; gap: 6px; max-width: 420px; margin: 0 auto; text-align: left; }
  .suggest button { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: none; cursor: pointer; color: var(--body); }
  .suggest button:hover { background: var(--hover); border-color: var(--line-strong); }

  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  .new { animation: rise 0.26s var(--ease) both; }

  /* ---------- Composer ---------- */
  .compose { flex-shrink: 0; padding-bottom: 16px; }
  .typing { height: 28px; display: flex; align-items: center; gap: 8px; padding-left: 2px; font-size: 12.5px; color: var(--muted); opacity: 0; transition: opacity 0.2s ease; }
  .typing.on { opacity: 1; }
  .typing b { color: var(--text); font-weight: 500; }
  .dots { display: inline-flex; gap: 3px; }
  .dots i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: blink 1.2s infinite ease-in-out; }
  .dots i:nth-child(2) { animation-delay: 0.15s; }
  .dots i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes blink { 0%, 60%, 100% { opacity: 0.25; } 30% { opacity: 1; } }
  .box {
    position: relative; display: grid; gap: 4px; padding: 10px 8px 8px 14px; border: 1px solid var(--line-strong); border-radius: 14px;
    background: var(--raised); transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .box:focus-within { border-color: color-mix(in srgb, var(--accent) 55%, transparent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .preview { max-height: 220px; overflow-y: auto; padding: 0 0 10px; margin-bottom: 6px; border-bottom: 1px solid var(--line); animation: rise 0.18s var(--ease); }
  .preview[hidden] { display: none; }
  .pv-h { margin-bottom: 4px; font-size: 12px; color: var(--faint); }
  .box textarea { width: 100%; height: 23px; max-height: 200px; resize: none; overflow-y: hidden; padding: 0; border: 0; outline: none; background: none; color: var(--text); font: 14.5px/1.6 var(--sans); }
  .box textarea::placeholder { color: var(--faint); }
  .box-row { display: flex; align-items: center; gap: 4px; }
  .box-row .icon { width: 30px; height: 30px; }
  .box-row .icon svg { width: 16px; height: 16px; }
  .hint { margin-left: auto; margin-right: 8px; font-size: 12px; color: var(--faint); }
  .send { width: 30px; height: 30px; border: 0; border-radius: 8px; background: var(--accent); color: #fff; cursor: pointer; display: grid; place-items: center; transition: background-color 0.15s ease, transform 0.1s ease; }
  .send:active { transform: scale(0.94); }
  .send:disabled { background: var(--active); color: var(--faint); cursor: default; transform: none; }
  .send svg { width: 15px; height: 15px; }
  .menu {
    position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); z-index: 5; display: none; padding: 4px;
    background: var(--overlay); border: 1px solid var(--line-strong); border-radius: 12px; box-shadow: var(--shadow);
  }
  .menu.open { display: block; animation: pop 0.16s var(--ease); transform-origin: bottom left; }
  .menu .pop-h { padding: 6px 8px 4px; }
  .menu button { width: 100%; display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 8px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; }
  .menu button.sel { background: var(--active); }
  .menu .tile { width: 26px; height: 26px; border-radius: 7px; }
  .menu .tile .logo { width: 14px; height: 14px; }
  .menu b { font-weight: 500; }
  .menu .m { margin-left: auto; color: var(--muted); }
  .jump {
    position: absolute; left: 50%; bottom: 128px; z-index: 4; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px;
    border: 1px solid var(--line-strong); border-radius: 999px; background: var(--overlay); color: var(--text); font-size: 12.5px; cursor: pointer;
    box-shadow: var(--shadow); opacity: 0; pointer-events: none; transform: translate(-50%, 6px); transition: opacity 0.18s ease, transform 0.18s var(--ease);
  }
  .jump.on { opacity: 1; pointer-events: auto; transform: translate(-50%, 0); }
  .jump svg { width: 14px; height: 14px; }

  /* ---------- Side panel ---------- */
  .side {
    width: var(--side-w); flex-shrink: 0; display: flex; flex-direction: column; background: var(--raised); border-left: 1px solid var(--line);
    transition: margin-right 0.24s var(--ease), visibility 0s linear 0s;
  }
  .app.side-off .side { margin-right: calc(-1 * var(--side-w) - 1px); visibility: hidden; transition: margin-right 0.24s var(--ease), visibility 0s linear 0.24s; }
  .side-head { flex-shrink: 0; height: 56px; display: flex; align-items: center; gap: 4px; padding: 0 10px 0 20px; border-bottom: 1px solid var(--line); }
  .side-head.deep { padding-left: 10px; }
  .side-head h2 { flex: 1; min-width: 0; margin: 0; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
  @keyframes inR { from { opacity: 0; transform: translateX(16px); } }
  @keyframes inL { from { opacity: 0; transform: translateX(-16px); } }
  .side-body.fwd > * { animation: inR 0.22s var(--ease) both; }
  .side-body.back > * { animation: inL 0.22s var(--ease) both; }
  .sect { padding: 18px 20px; }
  .sect + .sect { border-top: 1px solid var(--line); }
  .label { display: flex; justify-content: space-between; gap: 8px; margin: 0 0 8px; font-size: 13px; font-weight: 500; color: var(--muted); }
  .label .n { color: var(--faint); font-weight: 400; }
  .big { font: 500 32px/1.15 var(--mono); letter-spacing: -0.03em; color: var(--text); }
  .best-link { display: block; max-width: 100%; margin-top: 4px; padding: 0; border: 0; background: none; cursor: pointer; text-align: left; color: var(--muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .best-link:hover { color: var(--text); }
  .ledger { display: flex; align-items: flex-end; gap: 4px; height: 28px; margin-top: 16px; }
  .tick { width: 8px; padding: 0; border: 0; border-radius: 3px; background: var(--rule); opacity: 0.55; cursor: pointer; transform-origin: bottom; transition: opacity 0.12s ease, transform 0.16s var(--ease); }
  .tick.best, .tick:hover { opacity: 1; }
  .tick:hover { transform: scaleY(1.12); }

  .list { display: grid; gap: 1px; margin: 0 -10px; }
  .run {
    position: relative; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1px 12px; padding: 9px 10px 9px 18px;
    border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; transition: background-color 0.12s ease;
  }
  .run::before { content: ""; position: absolute; left: 7px; top: 9px; bottom: 9px; width: 3px; border-radius: 3px; background: var(--rule); }
  .run:hover { background: var(--hover); }
  .run.on { background: var(--active); }
  .run .id { font: 500 13px var(--mono); color: var(--text); }
  .run .note { margin-left: 8px; font-size: 12px; color: var(--muted); }
  .run .note.warn { color: var(--text); }
  .run .val { font: 13px var(--mono); color: var(--text); text-align: right; }
  .run .hyp { grid-column: 1 / -1; font-size: 13.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .runhead { position: relative; padding-left: 14px; }
  .runhead::before { content: ""; position: absolute; left: 0; top: 2px; bottom: 2px; width: 3px; border-radius: 3px; background: var(--rule); }
  .runhead .state { margin-top: 2px; font-size: 13px; color: var(--muted); }
  .runhead .hyp { margin-top: 10px; color: var(--body); font-size: 14px; }
  .facts { margin: 0; display: grid; grid-template-columns: 112px minmax(0, 1fr); }
  .facts dt, .facts dd { margin: 0; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 13.5px; }
  .facts dt { color: var(--muted); }
  .facts dd { color: var(--text); overflow-wrap: anywhere; }
  .facts dd.num { font-family: var(--mono); font-size: 12.5px; }
  .facts > :nth-last-child(-n + 2) { border-bottom: 0; }
  .alarm { position: relative; padding: 4px 0 4px 14px; font: 12.5px/1.5 var(--mono); color: var(--text); }
  .alarm::before { content: ""; position: absolute; left: 0; top: 4px; bottom: 4px; width: 3px; border-radius: 3px; background: var(--warn); }
  .alarm + .alarm { margin-top: 6px; }
  .thread { display: grid; gap: 2px; margin: 0 -10px; }
  .thread button { display: grid; gap: 2px; padding: 8px 10px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; }
  .thread button:hover { background: var(--hover); }
  .thread .sig .role { font-size: 13px; }
  .thread .ex { color: var(--muted); font-size: 13.5px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .who-head { display: flex; align-items: center; gap: 12px; }
  .who-head .tile { width: 40px; height: 40px; border-radius: 11px; }
  .who-head .tile .logo { width: 20px; height: 20px; }
  .who-head b { display: block; font-size: 15px; font-weight: 600; }
  .lead { margin: 12px 0 0; color: var(--body); font-size: 14px; }
  .quiet { color: var(--muted); }
  .btn { height: 34px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 8px; background: none; cursor: pointer; font-size: 13px; font-weight: 500; display: inline-flex; align-items: center; gap: 8px; transition: background-color 0.12s ease, transform 0.1s ease; }
  .btn:hover { background: var(--active); }
  .btn:active { transform: scale(0.97); }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn.primary:hover { filter: brightness(1.08); }
  .actions { display: flex; gap: 8px; margin-top: 16px; }

  /* ---------- Popovers: team, more menu, role card ---------- */
  @keyframes pop { from { opacity: 0; transform: scale(0.97) translateY(-4px); } }
  .pop {
    position: fixed; z-index: 30; width: 280px; padding: 6px; background: var(--overlay); border: 1px solid var(--line-strong);
    border-radius: 12px; box-shadow: var(--shadow); animation: pop 0.16s var(--ease); transform-origin: top right;
  }
  .pop[hidden] { display: none; }
  .pop-h { padding: 8px 8px 4px; font-size: 12px; font-weight: 500; color: var(--muted); }
  .pop-row { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 6px 8px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; font-size: 13.5px; }
  .pop-row:hover { background: var(--active); }
  .pop-row .tile { width: 28px; height: 28px; border-radius: 8px; }
  .pop-row .tile .logo { width: 14px; height: 14px; }
  .pop-row .t { display: grid; min-width: 0; flex: 1; line-height: 1.3; }
  .pop-row .t small { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pop-row .st { font-size: 12px; color: var(--faint); display: inline-flex; align-items: center; gap: 6px; }
  .pop-row .st.on { color: var(--good); }
  .pop-row .st i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .pop-row .check { margin-left: auto; color: var(--accent); width: 16px; height: 16px; }
  .pop-sep { height: 1px; margin: 6px 0; background: var(--line); }
  .card { padding: 10px 10px 6px; }
  .card .lead { font-size: 13.5px; margin-top: 10px; }
  .card .now { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); }
  .card .now b { color: var(--text); font-weight: 500; }
  .card .actions { margin-top: 12px; }
  .card .actions { align-items: center; justify-content: space-between; }
  .link-btn { padding: 8px 4px; border: 0; background: none; cursor: pointer; color: var(--muted); font-size: 13px; }
  .link-btn:hover { color: var(--text); }

  .scrim { display: none; }
  .only-narrow { display: none !important; }

  @media (max-width: 979px) {
    .only-narrow { display: inline-flex !important; }
    .only-wide { display: none !important; }
    .side {
      position: fixed; top: 0; right: 0; bottom: 0; z-index: 21; width: min(400px, 100%); margin: 0 !important; visibility: hidden;
      transform: translateX(100%); transition: transform 0.24s var(--ease), visibility 0s linear 0.24s; box-shadow: -16px 0 40px rgba(0,0,0,0.3);
    }
    .side.open { visibility: visible !important; transform: none; transition: transform 0.24s var(--ease); }
    .scrim { display: block; position: fixed; inset: 0; z-index: 20; background: rgba(0,0,0,0.4); opacity: 0; pointer-events: none; transition: opacity 0.2s ease; }
    .scrim.open { opacity: 1; pointer-events: auto; }
  }
  @media (max-width: 600px) {
    .top { padding-left: 16px; }
    .col { padding: 0 16px; }
    .ttl .sub, .best .lbl, .hint { display: none; }
    .stack .mini:nth-child(n + 4) { display: none; }
    .msg { grid-template-columns: 28px minmax(0, 1fr); gap: 10px; }
    .msg .tile { width: 28px; height: 28px; border-radius: 8px; }
    .ev-ic { width: 28px; }
    .ev-body > div { padding-left: 50px; }
    .body { font-size: 14px; }
    .model { display: none; }
    .hbtn, .icon, .box-row .icon { height: 40px; }
    .icon, .box-row .icon { width: 40px; }
    .send { width: 40px; height: 40px; border-radius: 10px; }
    .role { padding: 8px 0; margin: -8px 0; }
    .run-ref { padding: 12px 4px; margin: -12px -4px; }
  }
  @media (hover: none) { .msg:hover { background: none; } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<div class="app" id="app">
  <div class="main">
    <header class="top">
      <div class="ttl"><h1 id="title">MnM</h1><span class="sub" id="sub"></span></div>
      <button class="hbtn best" id="bestBtn" type="button" aria-controls="side" aria-expanded="true" title="Show or hide runs"></button>
      <button class="hbtn stack" id="teamBtn" type="button" aria-haspopup="dialog" aria-expanded="false" title="Team"></button>
      <button class="icon" id="moreBtn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Settings" title="Settings">
        <svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></g></svg>
      </button>
    </header>

    <main class="feed" id="feed" aria-live="polite"><div class="col" id="feedCol"></div></main>
    <button class="jump" id="jump" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14m-6-6l6 6l6-6"/></svg>New messages</button>

    <footer class="compose"><div class="col">
      <div class="typing" id="typing" aria-live="polite"></div>
      <form class="box" id="form">
        <div class="menu" id="menu" role="listbox" aria-label="Mention a role"></div>
        <div class="preview" id="preview" hidden><div class="pv-h">Preview</div><div class="body" id="previewBody"></div></div>
        <textarea id="input" rows="1" placeholder="Message the team · @ to mention a role" autocomplete="off" aria-label="Message"></textarea>
        <div class="box-row">
          <span class="hint">Enter to send · Shift+Enter for a new line</span>
          <button class="send" id="send" type="submit" aria-label="Send" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="m5 12l7-7l7 7m-7 7V5"/></svg>
          </button>
        </div>
      </form>
    </div></footer>
  </div>

  <div class="scrim" id="scrim"></div>
  <aside class="side" id="side" aria-label="Runs and details">
    <div class="side-head" id="sideHead">
      <button class="icon" id="backBtn" type="button" aria-label="Back to runs" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m15 18l-6-6l6-6"/></svg>
      </button>
      <h2 id="sideTitle">Runs</h2>
      <button class="icon only-narrow" id="closeBtn" type="button" aria-label="Close panel" title="Close panel">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="side-body" id="sideBody"></div>
  </aside>
  <div class="pop" id="pop" hidden></div>
</div>

<script>
const ROLES = ["builder", "scout", "reviewer", "questioner"];
const TEAM = [...ROLES, "watchdog"];
const ROLE_RE = /(^|\s)@(builder|scout|reviewer|questioner)\b/gi;
const state = { data: null, sig: "", view: { kind: "runs" }, seen: new Set(), open: new Set(), first: true, menuIdx: 0, menuItems: [] };
const $ = (id) => document.getElementById(id);
const narrow = () => matchMedia("(max-width: 979px)").matches;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

const P = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
const S = (d, w = 1.8) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${w}" d="${d}"/></svg>`;
const LOGOS = {
  anthropic: { name: "Anthropic", svg: P("M17.304 3.541h-3.672l6.696 16.918H24Zm-10.608 0L0 20.459h3.744l1.37-3.553h7.005l1.369 3.553h3.744L10.536 3.541Zm-.371 10.223L8.616 7.82l2.291 5.945Z") },
  openai: { name: "OpenAI", svg: P("M22.282 9.821a6 6 0 0 0-.516-4.91a6.05 6.05 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a6 6 0 0 0-3.998 2.9a6.05 6.05 0 0 0 .743 7.097a5.98 5.98 0 0 0 .51 4.911a6.05 6.05 0 0 0 6.515 2.9A6 6 0 0 0 13.26 24a6.06 6.06 0 0 0 5.772-4.206a6 6 0 0 0 3.997-2.9a6.06 6.06 0 0 0-.747-7.073M13.26 22.43a4.48 4.48 0 0 1-2.876-1.04l.141-.081l4.779-2.758a.8.8 0 0 0 .392-.681v-6.737l2.02 1.168a.07.07 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494M3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085l4.783 2.759a.77.77 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646M2.34 7.896a4.5 4.5 0 0 1 2.366-1.973V11.6a.77.77 0 0 0 .388.677l5.815 3.354l-2.02 1.168a.08.08 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.08.08 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667m2.01-3.023l-.141-.085l-4.774-2.782a.78.78 0 0 0-.785 0L9.409 9.23V6.897a.07.07 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.8.8 0 0 0-.393.681zm1.097-2.365l2.602-1.5l2.607 1.5v2.999l-2.597 1.5l-2.607-1.5Z") },
  google: { name: "Google", svg: P("M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68q.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58a12.3 12.3 0 0 1-2.58-3.81Q12 2.490 12 0q0 2.49-.96 4.68q-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96q2.19.93 3.81 2.55t2.55 3.81") },
  mistral: { name: "Mistral", svg: P("M17.143 3.429v3.428h-3.429v3.429h-3.428V6.857H6.857V3.43H3.43v13.714H0v3.428h10.286v-3.428H6.857v-3.429h3.429v3.429h3.429v-3.429h3.428v3.429h-3.428v3.428H24v-3.428h-3.43V3.429z") },
  meta: { name: "Meta", svg: P("M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a7 7 0 0 0 .265.86a5.3 5.3 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927c1.497 0 2.633-.671 3.965-2.444c.76-1.012 1.144-1.626 2.663-4.32l.756-1.339l.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314c1.046.987 1.992 1.22 3.06 1.22c1.075 0 1.876-.355 2.455-.843a3.7 3.7 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745c0-2.72-.681-5.357-2.084-7.45c-1.282-1.912-2.957-2.930-4.716-2.930c-1.047 0-2.088.467-3.053 1.308c-.652.57-1.257 1.29-1.82 2.05c-.69-.875-1.335-1.547-1.958-2.056c-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999c1.132 1.748 1.647 4.195 1.647 6.4c0 1.548-.368 2.9-1.839 2.9c-.58 0-1.027-.23-1.664-1.004c-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a45 45 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327c1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446c.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338c-1.191 1.649-1.81 1.817-2.486 1.817c-.524 0-1.038-.237-1.383-.794c-.263-.426-.464-1.13-.464-2.046c0-2.221.63-4.535 1.660-6.088c.454-.687.964-1.226 1.533-1.533a2.260 2.260 0 0 1 1.088-.285") },
  xai: { name: "xAI", svg: P("M14.234 10.162L22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299l-.929-1.329L3.076 1.56h3.182l5.965 8.532l.929 1.329l7.754 11.09h-3.182z") },
};
const WATCH_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zm-8-5v4m0 4h.01"/></svg>`;
const USER_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></g></svg>`;
const ICON = {
  reply: S("M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"),
  run: S("M3 3v16a2 2 0 0 0 2 2h16M7 16l4-4l4 4l6-6"),
  doc: S("M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7ZM14 2v4a2 2 0 0 0 2 2h4M9 13h6m-6 4h6"),
  chev: S("m9 18l6-6l-6-6", 2),
  check: S("M20 6L9 17l-5-5", 2),
};

function providerKey(s) {
  s = String(s || "").toLowerCase();
  if (/anthropic|claude|opus|sonnet|haiku|fable/.test(s)) return "anthropic";
  if (/openai|gpt|codex|\bo[1-9]\b|chatgpt/.test(s)) return "openai";
  if (/google|gemini|gemma|antigravity/.test(s)) return "google";
  if (/mistral|codestral|magistral/.test(s)) return "mistral";
  if (/meta|llama/.test(s)) return "meta";
  if (/xai|grok/.test(s)) return "xai";
  return "";
}
function esc(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function fmtTokens(n) { n = Number(n || 0); return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n); }
function fmtNum(v) { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) ? n.toFixed(4) : "—"; }
function words(s) { return String(s || "").toLowerCase().replace(/_/g, " "); }
function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

/* ---------- People ---------- */
function member(id, msg) {
  const d = state.data || {};
  const m = d.members?.[id] || { name: id, role: "" };
  const live = d.agents?.[id] || {};
  const model = (msg && msg.source_model) || live.model || m.default_model || "";
  const provider = live.provider || m.default_provider || "";
  const key = providerKey(model) || providerKey(provider);
  return {
    id, name: m.name || id, role: m.role || "", model, provider, key,
    providerName: key ? LOGOS[key].name : provider,
    task: live.task || m.default_task || "",
    status: (d.typing || []).includes(id) ? "working" : (live.status || "idle"),
    tokens: Number(live.tokens || (Number(live.tokens_in || 0) + Number(live.tokens_out || 0)) || 0),
  };
}
const busy = (p) => p.status === "working" || p.status === "auditing";
function logo(p) {
  if (p.id === "watchdog") return `<span class="logo" title="ledger.py, no model">${WATCH_SVG}</span>`;
  if (p.id === "user") return `<span class="logo">${USER_SVG}</span>`;
  if (p.key) return `<span class="logo" title="${esc(LOGOS[p.key].name)}">${LOGOS[p.key].svg}</span>`;
  return `<span class="logo badge" aria-hidden="true">${esc((p.provider || p.name || "?").trim().charAt(0).toUpperCase())}</span>`;
}
function tile(p) { return `<span class="tile${p.id === "watchdog" ? " watch" : p.id === "user" ? " me" : ""}">${logo(p)}</span>`; }
function modelLabel(p) { return p.id === "watchdog" ? "ledger.py" : p.id === "user" ? "" : p.model; }
function statusText(p) { return p.id === "watchdog" ? "on every run" : p.status; }

/* ---------- Text ---------- */
function math(expr, display) {
  if (window.katex) { try { return katex.renderToString(expr.trim(), { displayMode: display, throwOnError: false }); } catch (e) {} }
  return `<code>${esc(expr)}</code>`;
}
function inline(line) {
  const slots = [];
  const stash = (html) => `\u0000${slots.push(html) - 1}\u0000`;
  let s = String(line);
  s = s.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${esc(c)}</code>`));
  s = s.replace(/\$([^$\n]+)\$/g, (_, m) => stash(math(m, false)));
  s = esc(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(ROLE_RE, (_, pre, id) => `${pre}<span class="mention" data-agent="${id.toLowerCase()}">@${id}</span>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[+i]);
}
const KW = new Set("and as assert async await break case catch class const continue def del elif else except export extends false False finally for from function if import in is lambda let new None not null or pass raise return self static super switch this throw true True try typeof var while with yield".split(" "));
function highlight(code) {
  const re = /(#[^\n]*|\/\/[^\n]*)|("{3}[\s\S]*?"{3}|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?(?:e-?\d+)?)\b|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)/g;
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const t = esc(m[0]);
    out += m[1] ? `<span class="hc">${t}</span>` : m[2] ? `<span class="hs">${t}</span>` : m[3] ? `<span class="hn">${t}</span>`
      : m[4] ? (KW.has(m[4]) ? `<span class="hk">${t}</span>` : `<span class="hf">${t}</span>`) : KW.has(m[5]) ? `<span class="hk">${t}</span>` : t;
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}
function codeBlock(code, lang) {
  return `<div class="codeblock"><div class="code-h"><span>${esc(lang || "code")}</span><button class="copy" type="button" data-copy>Copy</button></div><pre><code>${highlight(code)}</code></pre></div>`;
}
function render(text) {
  const out = [];
  for (const part of String(text || "").split(/(```[\w-]*\n[\s\S]*?```|\$\$[\s\S]*?\$\$)/g)) {
    if (!part) continue;
    if (part.startsWith("```")) {
      const lang = (/^```([\w-]*)/.exec(part) || [])[1] || "";
      out.push(codeBlock(part.replace(/^```[\w-]*\n?/, "").replace(/\n?```$/, ""), lang));
      continue;
    }
    if (part.startsWith("$$")) { out.push(`<div class="math-block">${math(part.slice(2, -2), true)}</div>`); continue; }
    const lines = part.split("\n");
    let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    const open = (kind) => { if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; } };
    const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      let m;
      if (!t) { close(); continue; }
      if (/^(-{3,}|\*{3,})$/.test(t)) { close(); out.push("<hr>"); continue; }
      if ((m = /^(#{1,4})\s+(.*)$/.exec(t))) { close(); out.push(`<h4 class="h${m[1].length}">${inline(m[2])}</h4>`); continue; }
      if (t.startsWith("|") && /^\|?\s*:?-{2,}/.test((lines[i + 1] || "").trim())) {
        close();
        const head = cells(t);
        const body = [];
        i += 2;
        while (i < lines.length && lines[i].trim().startsWith("|")) body.push(cells(lines[i++]));
        i--;
        out.push(`<div class="table"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
        continue;
      }
      if ((m = /^[-•*]\s+(.*)$/.exec(t))) { open("ul"); out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = /^\d+[.)]\s+(.*)$/.exec(t))) { open("ol"); out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = /^>\s?(.*)$/.exec(t))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
      close();
      out.push(`<p>${inline(t)}</p>`);
    }
    close();
  }
  return out.join("");
}
function plain(text, n) { return String(text || "").replace(/```[\s\S]*?```/g, "[code]").replace(/^\s*([-•]|#{1,4}|>|\d+[.)])\s+/gm, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*$]/g, "").replace(/\s+/g, " ").trim().slice(0, n); }

/* ---------- Ledger ---------- */
function rows() { return state.data?.ledger?.rows || []; }
function runRow(id) { return rows().find(r => r.exp_id === id); }
function decisionClass(d) {
  d = String(d || "");
  return d === "KEEP" || d === "BASELINE" ? "keep" : /REVERT|CRASH|BLOCKED/.test(d) ? "revert" : "open";
}
function ruleOf(id) { const r = id && runRow(id); return r ? "rule-" + decisionClass(r.decision) : id ? "rule-none" : ""; }
function alarmsOf(r) { return r && r.alarms && r.alarms !== "OK" ? r.alarms.split(/;\s*/).filter(Boolean) : []; }
function ledgerStrip(L) {
  const rs = rows().filter(r => Number.isFinite(Number(r.metric_val)));
  if (rs.length < 2) return "";
  const vs = rs.map(r => Number(r.metric_val)), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const good = (v) => (L.goal === "min" ? (hi - v) / span : (v - lo) / span);
  return `<div class="ledger" role="list" aria-label="Runs in order">${rs.map(r => {
    const best = L.best && L.best.exp_id === r.exp_id;
    return `<button type="button" role="listitem" class="tick rule-${decisionClass(r.decision)}${best ? " best" : ""}" data-exp="${esc(r.exp_id)}" title="${esc(r.exp_id)} · ${fmtNum(r.metric_val)} · ${esc(words(r.decision))}" style="height:${Math.round(10 + 18 * good(Number(r.metric_val)))}px"></button>`;
  }).join("")}</div>`;
}

/* ---------- Header ---------- */
function renderHeader(d) {
  $("title").textContent = d.title || "MnM";
  document.title = (d.title ? d.title + " · " : "") + "MnM — Make No Mistake";
  const L = d.ledger, n = L ? L.rows.length : 0;
  $("sub").textContent = n ? `${n} run${n === 1 ? "" : "s"}` : "No runs yet";
  $("bestBtn").innerHTML = L && L.best
    ? `<span class="lbl">Best ${esc(L.metric)}</span><span class="num">${fmtNum(L.best.metric_val)}</span>`
    : `<span>Runs</span>`;
  $("teamBtn").innerHTML = TEAM.map(id => { const p = member(id); return `<span class="mini${id === "watchdog" ? " watch" : ""}${busy(p) ? " busy" : ""}">${logo(p)}</span>`; }).join("");
  const working = TEAM.map(member).filter(busy).map(p => p.name);
  $("teamBtn").title = working.length ? `Team · ${working.join(", ")} working` : "Team";
}

/* ---------- Feed ---------- */
function groupsOf(msgs) {
  const groups = [];
  for (const m of msgs) {
    const last = groups[groups.length - 1];
    const solo = m.who === "system" || m.who === "watchdog";
    if (last && !solo && last.who === m.who && !m.reply_to && (last.items[0].exp_id || "") === (m.exp_id || "")) last.items.push(m);
    else groups.push({ who: m.who, items: [m] });
  }
  return groups;
}
function eventHtml(m, fresh) {
  const lines = String(m.text).split("\n");
  const head = lines[0].replace(/:\s*$/, "");
  const rest = lines.slice(1).join("\n").trim();
  const open = state.open.has(m.id);
  const headHtml = esc(head).replace(/^(\S+)/, "<b>$1</b>");
  return `<div class="event ${ruleOf(m.exp_id) || "rule-open"}${open ? " open" : ""}${fresh ? " new" : ""}" data-ids="${esc(m.id)}">
    <button class="ev-line" type="button" data-toggle="${esc(m.id)}" aria-expanded="${open}"${rest ? "" : " disabled"}>
      <span class="ev-ic">${WATCH_SVG}</span><span class="ev-text">${headHtml}</span>${rest ? `<span class="chev">${ICON.chev}</span>` : ""}<time class="mono">${esc(m.time || "")}</time>
    </button>
    ${rest ? `<div class="ev-body"><div><div class="body">${render(rest)}</div></div></div>` : ""}
  </div>`;
}
function renderFeed(d, stick) {
  const feed = $("feed"), col = $("feedCol");
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
  const msgs = (d.messages || []).filter(m => m.text);
  if (!msgs.length) {
    col.innerHTML = `<div class="empty"><h2>The team posts here as it works</h2><p>Ask something to get started.</p><div class="suggest">${[
      ["builder", "@builder audit the data and plan the first experiment"],
      ["scout", "@scout find prior work that already solves this"],
      ["questioner", "@questioner what would prove the best result is real?"],
    ].map(([id, t]) => `<button type="button" data-suggest="${esc(t)}">${tile(member(id))}<span>${esc(t)}</span></button>`).join("")}</div></div>`;
    state.first = false;
    return;
  }
  const byId = Object.fromEntries(msgs.map(m => [m.id, m]));
  let anyNew = false;
  const html = [];
  for (const g of groupsOf(msgs)) {
    const head = g.items[0];
    const fresh = !state.first && g.items.some(m => !state.seen.has(m.id));
    anyNew = anyNew || fresh;
    if (g.who === "system") { html.push(`<div class="divider${fresh ? " new" : ""}">${esc(head.text)}</div>`); continue; }
    if (g.who === "watchdog") { html.push(eventHtml(head, fresh)); continue; }
    const ids = g.items.map(m => m.id).join(" ");
    const body = `<div class="body">${g.items.map(m => render(m.text)).join("")}</div>`;
    const q = head.reply_to && byId[head.reply_to] ? `<div class="quote">↳ ${esc(member(byId[head.reply_to].who).name)}: ${esc(plain(byId[head.reply_to].text, 90))}</div>` : "";
    if (g.who === "user") {
      html.push(`<article class="msg me${fresh ? " new" : ""}" data-ids="${esc(ids)}"><div class="bubble">${q}${body}</div><div class="me-meta">You${head.time ? " · " + esc(head.time) : ""}</div></article>`);
      continue;
    }
    const p = member(g.who, head);
    const exp = head.exp_id;
    const ev = [...g.items].reverse().find(m => m.evidence || m.artifact);
    const model = modelLabel(p);
    const tools = [
      `<button class="tb" type="button" data-reply="${esc(p.id)}" title="Reply to ${esc(p.name)}" aria-label="Reply to ${esc(p.name)}">${ICON.reply}</button>`,
      ev ? `<button class="tb" type="button" data-msg="${esc(ev.id)}" title="Evidence" aria-label="Evidence">${ICON.doc}</button>` : "",
    ].join("");
    html.push(`<article class="msg ${ruleOf(exp)}${fresh ? " new" : ""}" data-ids="${esc(ids)}">${tile(p)}<div class="mc">
      <div class="sig"><button class="role" type="button" data-who="${esc(p.id)}" title="${esc(model)}">${esc(p.name)}</button>${exp ? `<button class="run-ref" type="button" data-exp="${esc(exp)}">${esc(exp)}</button>` : ""}<time class="mono">${esc(head.time || "")}</time></div>
      ${q}${body}</div><div class="tools">${tools}</div></article>`);
  }
  const top = feed.scrollTop;
  col.innerHTML = html.join("");
  msgs.forEach(m => state.seen.add(m.id));
  if (stick || nearBottom || state.first) { feed.scrollTop = feed.scrollHeight; $("jump").classList.remove("on"); }
  else { feed.scrollTop = top; if (anyNew) $("jump").classList.add("on"); }
  state.first = false;
}
function renderTyping(d) {
  const who = (d.typing || []).map(id => member(id));
  const el = $("typing");
  if (!who.length) { el.classList.remove("on"); return; }
  const names = who.map(p => `<b>${esc(p.name)}</b>`);
  const list = names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  el.innerHTML = `<span class="dots"><i></i><i></i><i></i></span><span>${list} ${names.length === 1 ? "is" : "are"} working</span>`;
  el.classList.add("on");
}
function markSelected() {
  const v = state.view;
  document.querySelectorAll("#sideBody .run[data-exp]").forEach(b => b.classList.toggle("on", v.kind === "run" && b.dataset.exp === v.id));
}
function jumpTo(msgId) {
  const el = [...document.querySelectorAll("#feedCol [data-ids]")].find(a => a.dataset.ids.split(" ").includes(msgId));
  if (!el) return;
  if (narrow()) closeSide();
  el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1200);
}
$("feed").addEventListener("scroll", () => {
  const f = $("feed");
  if (f.scrollHeight - f.scrollTop - f.clientHeight < 80) $("jump").classList.remove("on");
  closePop();
});
$("jump").onclick = () => { const f = $("feed"); f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); $("jump").classList.remove("on"); };

/* ---------- Side panel ---------- */
let lastFocus = null;
function openSide() {
  if (narrow()) {
    if ($("side").classList.contains("open")) return;
    lastFocus = document.activeElement;
    $("side").classList.add("open");
    $("scrim").classList.add("open");
  } else if ($("app").classList.contains("side-off")) setSideWide(true);
}
function closeSide() {
  if (narrow()) {
    $("side").classList.remove("open");
    $("scrim").classList.remove("open");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ focusVisible: false });
  } else setSideWide(false);
}
function setSideWide(on) {
  $("app").classList.toggle("side-off", !on);
  $("bestBtn").setAttribute("aria-expanded", String(on));
  store.set("mnm-side", on ? "on" : "off");
}
function show(view, dir = "fwd") {
  state.view = view;
  renderSide(dir);
  openSide();
  $("sideBody").scrollTop = 0;
}
function renderSide(dir) {
  const v = state.view;
  const out = v.kind === "run" ? runView(v.id) : v.kind === "agent" ? agentView(v.id) : v.kind === "evidence" ? evidenceView(v.msg) : runsView();
  $("sideTitle").innerHTML = out.title;
  const body = $("sideBody");
  body.innerHTML = out.body;
  $("backBtn").hidden = v.kind === "runs";
  $("sideHead").classList.toggle("deep", v.kind !== "runs");
  if (dir) { body.classList.remove("fwd", "back"); void body.offsetWidth; body.classList.add(dir); }
  markSelected();
}

function runsView() {
  const L = state.data?.ledger;
  const parts = [];
  if (L && L.best) {
    parts.push(`<section class="sect"><div class="label"><span>Best ${esc(L.metric)}</span><span>${L.goal === "min" ? "lower" : "higher"} is better</span></div>
      <div class="big">${fmtNum(L.best.metric_val)}</div>
      <button class="best-link" type="button" data-exp="${esc(L.best.exp_id)}"><span class="mono">${esc(L.best.exp_id)}</span> · ${esc(L.best.hypothesis || "")}</button>
      ${ledgerStrip(L)}</section>`);
  }
  const all = [...rows()].reverse();
  parts.push(`<section class="sect"><div class="label"><span>All runs <span class="n">${all.length}</span></span></div>${all.length ? `<div class="list">${all.map(r => {
    const n = alarmsOf(r).length;
    const note = L?.best?.exp_id === r.exp_id ? `<span class="note">best</span>` : n ? `<span class="note warn">${n} alarm${n > 1 ? "s" : ""}</span>` : `<span class="note">${esc(words(r.decision))}</span>`;
    return `<button class="run rule-${decisionClass(r.decision)}" type="button" data-exp="${esc(r.exp_id)}"><span><span class="id">${esc(r.exp_id)}</span>${note}</span><span class="val">${fmtNum(r.metric_val)}</span><span class="hyp">${esc(r.hypothesis || "")}</span></button>`;
  }).join("")}</div>` : `<p class="quiet" style="margin:0">No runs yet. They appear here when the Builder logs them.</p>`}</section>`);
  return { title: "Runs", body: parts.join("") };
}
function thread(list) {
  if (!list.length) return `<p class="quiet" style="margin:0">No messages yet.</p>`;
  return `<div class="thread">${list.map(m => { const p = member(m.who, m); return `<button type="button" data-jump="${esc(m.id)}"><span class="sig"><span class="role">${esc(p.name)}</span><time class="mono">${esc(m.time || "")}</time></span><span class="ex">${esc(plain(m.text, 200))}</span></button>`; }).join("")}</div>`;
}
function runView(id) {
  const r = runRow(id);
  const L = state.data?.ledger || {};
  const msgs = (state.data?.messages || []).filter(m => m.exp_id === id && m.text);
  const parts = [];
  if (!r) {
    parts.push(`<section class="sect"><div class="runhead rule-none"><div class="big" style="font-size:22px">${esc(id)}</div><div class="state">Not in the ledger yet. It appears once the run is logged.</div></div></section>`);
  } else {
    const gap = r.train_val ? Math.abs(Number(r.metric_val) - Number(r.train_val)).toFixed(4) : null;
    const delta = r.delta_vs_best ? `${Number(r.delta_vs_best) >= 0 ? "+" : ""}${fmtNum(r.delta_vs_best)} vs best` : "";
    parts.push(`<section class="sect"><div class="runhead rule-${decisionClass(r.decision)}">
      <div class="label" style="margin-bottom:4px"><span>${esc(L.metric || "metric")}</span></div>
      <div class="big">${fmtNum(r.metric_val)}${r.metric_std ? `<span class="quiet" style="font-size:14px"> ± ${fmtNum(r.metric_std)}</span>` : ""}</div>
      <div class="state">${esc(cap(words(r.decision) || "—"))}${delta ? " · " + delta : ""}</div>
      <div class="hyp">${esc(r.hypothesis || "No hypothesis recorded.")}</div></div></section>`);
    const al = alarmsOf(r);
    if (al.length) parts.push(`<section class="sect"><div class="label"><span>Alarms <span class="n">${al.length}</span></span></div>${al.map(a => `<div class="alarm">${esc(a)}</div>`).join("")}</section>`);
    parts.push(`<section class="sect"><div class="label"><span>Details</span></div><dl class="facts">
      ${r.train_val ? `<dt>Train</dt><dd class="num">${fmtNum(r.train_val)} (gap ${gap})</dd>` : ""}
      ${r.secondary ? `<dt>Also</dt><dd class="num">${esc(r.secondary)}</dd>` : ""}
      ${r.p_value ? `<dt>p-value</dt><dd class="num">${fmtNum(r.p_value)}</dd>` : ""}
      <dt>Scale</dt><dd>${esc(r.scale || "full")}, ${esc(r.n_seeds || 1)} seed${r.n_seeds == 1 || !r.n_seeds ? "" : "s"}${r.kind && r.kind !== "optimize" ? `, ${esc(r.kind)}` : ""}</dd>
      <dt>Leak audit</dt><dd>${r.leak_checked === "yes" ? "Passed" : "Not run"}</dd>
      <dt>Wall time</dt><dd class="num">${Number(r.wall_s || 0).toFixed(1)} s</dd>
      ${r.git_sha ? `<dt>Commit</dt><dd class="num">${esc(r.git_sha)}</dd>` : ""}
    </dl></section>`);
  }
  parts.push(`<section class="sect"><div class="label"><span>Discussion <span class="n">${msgs.length}</span></span></div>${thread(msgs)}</section>`);
  return { title: `<span class="mono" style="font-size:13.5px">${esc(id)}</span>`, body: parts.join("") };
}
function agentView(id) {
  const p = member(id);
  const msgs = (state.data?.messages || []).filter(m => m.who === id && m.text).slice(-5).reverse();
  const watch = id === "watchdog";
  const parts = [`<section class="sect"><div class="who-head">${tile(p)}<div><b>${esc(p.name)}</b><span class="mono quiet">${esc(modelLabel(p) || "")}</span></div></div>
    <p class="lead">${esc(p.role)}</p>${watch ? "" : `<div class="actions"><button class="btn primary" type="button" data-reply="${esc(id)}">Message ${esc(p.name)}</button></div>`}</section>`];
  parts.push(`<section class="sect"><div class="label"><span>Details</span></div><dl class="facts">${watch
    ? `<dt>Source</dt><dd>Alarms from <span class="mono">ledger.py</span></dd><dt>Cost</dt><dd>No model, 0 tokens</dd>`
    : `<dt>Status</dt><dd>${esc(cap(p.status))}</dd><dt>Working on</dt><dd>${esc(p.task || "—")}</dd><dt>Provider</dt><dd>${esc(p.providerName || "—")}</dd><dt>Tokens</dt><dd class="num">${fmtTokens(p.tokens)}</dd>`}</dl></section>`);
  parts.push(`<section class="sect"><div class="label"><span>Recent messages</span></div>${thread(msgs)}</section>`);
  return { title: esc(p.name), body: parts.join("") };
}
function evidenceView(msgId) {
  const m = (state.data?.messages || []).find(x => x.id === msgId);
  if (!m) return { title: "Evidence", body: `<section class="sect"><p class="quiet" style="margin:0">This message is no longer in the log.</p></section>` };
  const p = member(m.who, m);
  const parts = [`<section class="sect"><div class="label"><span>${esc(p.name)} · ${esc(m.time || "")}</span></div><div class="body">${render(m.text)}</div>
    <div class="actions"><button class="btn" type="button" data-jump="${esc(m.id)}">Show in chat</button></div></section>`];
  const facts = [
    m.evidence && `<dt>Evidence</dt><dd>${esc(m.evidence)}</dd>`,
    m.artifact && `<dt>File</dt><dd class="num">${esc(m.artifact)}</dd>`,
    m.exp_id && `<dt>Run</dt><dd><button class="run-ref" type="button" data-exp="${esc(m.exp_id)}" style="font-size:12.5px">${esc(m.exp_id)}</button></dd>`,
    m.git_sha && `<dt>Commit</dt><dd class="num">${esc(m.git_sha)}</dd>`,
    m.session_id && `<dt>Session</dt><dd class="num">${esc(m.session_id)}</dd>`,
    m.provenance && `<dt>Source</dt><dd>${esc(cap(words(m.provenance)))}</dd>`,
  ].filter(Boolean);
  if (facts.length) parts.push(`<section class="sect"><div class="label"><span>Sources</span></div><dl class="facts">${facts.join("")}</dl></section>`);
  return { title: "Evidence", body: parts.join("") };
}

/* ---------- Popovers ---------- */
let popAnchor = null;
function openPop(anchor, html, align = "right") {
  const pop = $("pop");
  if (popAnchor === anchor && !pop.hidden) return closePop();
  closePop();
  popAnchor = anchor;
  pop.innerHTML = html;
  pop.hidden = false;
  pop.style.animation = "none"; void pop.offsetWidth; pop.style.animation = "";
  const a = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  let left = align === "right" ? a.right - w : a.left;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = a.bottom + 8;
  if (top + h > innerHeight - 8) top = Math.max(8, a.top - h - 6);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
  pop.style.transformOrigin = `${align === "right" ? "top right" : "top left"}`;
  if (anchor.hasAttribute("aria-expanded")) anchor.setAttribute("aria-expanded", "true");
}
function closePop() {
  const pop = $("pop");
  if (pop.hidden) return false;
  pop.hidden = true;
  if (popAnchor && popAnchor.hasAttribute("aria-expanded")) popAnchor.setAttribute("aria-expanded", "false");
  popAnchor = null;
  return true;
}
function teamPop() {
  return `<div class="pop-h">Team</div>${TEAM.map(id => {
    const p = member(id);
    return `<button class="pop-row" type="button" data-agent="${id}">${tile(p)}<span class="t"><span>${esc(p.name)}</span><small class="mono">${esc(modelLabel(p) || "")}</small></span><span class="st${busy(p) ? " on" : ""}"><i></i>${esc(statusText(p))}</span></button>`;
  }).join("")}`;
}
function roleCard(id) {
  const p = member(id);
  const watch = id === "watchdog";
  return `<div class="card"><div class="who-head">${tile(p)}<div><b>${esc(p.name)}</b><span class="mono quiet">${esc(modelLabel(p) || "")}</span></div></div>
    <p class="lead">${esc(p.role)}</p>
    ${watch ? "" : `<div class="now"><b>${esc(cap(p.status))}</b>${p.task ? ` · ${esc(p.task)}` : ""}<br>${fmtTokens(p.tokens)} tokens · ${esc(p.providerName || "")}</div>`}
    <div class="actions">${watch ? "" : `<button class="btn primary" type="button" data-reply="${esc(id)}">Message ${esc(p.name)}</button>`}<button class="link-btn" type="button" data-agent="${esc(id)}">Details</button></div></div>`;
}
function morePop() {
  const t = store.get("mnm-theme") || "system";
  const row = (k, l) => `<button class="pop-row" type="button" data-theme-set="${k}" role="menuitemradio" aria-checked="${t === k}">${l}${t === k ? `<span class="check">${ICON.check}</span>` : ""}</button>`;
  return `<div class="pop-h">Theme</div>${row("system", "Match system")}${row("light", "Light")}${row("dark", "Dark")}
    <div class="pop-sep"></div><div class="pop-h" style="padding-bottom:8px">Press <span class="mono">/</span> to type · <span class="mono">Esc</span> to close</div>`;
}
$("teamBtn").onclick = (e) => { e.stopPropagation(); openPop($("teamBtn"), teamPop()); };
$("moreBtn").onclick = (e) => { e.stopPropagation(); openPop($("moreBtn"), morePop()); };
$("bestBtn").onclick = () => {
  const shown = narrow() ? $("side").classList.contains("open") : !$("app").classList.contains("side-off");
  if (shown && state.view.kind === "runs") return closeSide();
  show({ kind: "runs" }, state.view.kind === "runs" ? null : "back");
};
$("closeBtn").onclick = closeSide;
$("scrim").onclick = closeSide;
$("backBtn").onclick = () => show({ kind: "runs" }, "back");

/* ---------- One click handler for everything with a data-action ---------- */
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-toggle],[data-reply],[data-who],[data-agent],[data-exp],[data-msg],[data-jump],[data-suggest],[data-theme-set],[data-copy]");
  const inPop = e.target.closest("#pop");
  if (!t) {
    if (!inPop) closePop();
    const msg = e.target.closest(".msg");
    if (msg && matchMedia("(hover: none)").matches) { document.querySelectorAll(".msg.show").forEach(x => x !== msg && x.classList.remove("show")); msg.classList.toggle("show"); }
    return;
  }
  if (t.closest("#menu")) return;
  const d = t.dataset;
  if (d.toggle) {
    const ev = t.closest(".event");
    const open = !state.open.has(d.toggle);
    open ? state.open.add(d.toggle) : state.open.delete(d.toggle);
    ev.classList.toggle("open", open);
    t.setAttribute("aria-expanded", String(open));
    return;
  }
  if (t.hasAttribute("data-copy")) {
    const code = t.closest(".codeblock")?.querySelector("code")?.innerText || "";
    navigator.clipboard?.writeText(code).then(() => { t.textContent = "Copied"; setTimeout(() => { t.textContent = "Copy"; }, 1200); }).catch(() => {});
    return;
  }
  if (d.themeSet) { setTheme(d.themeSet, true); $("pop").innerHTML = morePop(); return; }
  if (d.who) { e.stopPropagation(); return openPop(t, roleCard(d.who), "left"); }
  closePop();
  if (d.reply) { if (narrow()) closeSide(); return setInput(`@${d.reply} `); }
  if (d.suggest) return setInput(d.suggest);
  if (d.jump) return jumpTo(d.jump);
  if (d.agent) return show({ kind: "agent", id: d.agent });
  if (d.msg) return show({ kind: "evidence", msg: d.msg });
  if (d.exp) return show({ kind: "run", id: d.exp });
});

/* ---------- Theme ---------- */
function setTheme(mode, save) {
  if (save) store.set("mnm-theme", mode);
  const t = mode === "system" || !mode ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : mode;
  document.documentElement.dataset.theme = t;
}
setTheme(new URLSearchParams(location.search).get("theme") || store.get("mnm-theme") || "system");
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if ((store.get("mnm-theme") || "system") === "system") setTheme("system"); });
if (store.get("mnm-side") === "off") setSideWide(false);

/* ---------- Composer ---------- */
const input = $("input"), menu = $("menu"), send = $("send");
function fit() {
  input.style.height = "0px";
  const h = Math.max(input.scrollHeight, 23);
  input.style.height = Math.min(h, 200) + "px";
  input.style.overflowY = h > 200 ? "auto" : "hidden";
}
function setInput(v) { input.value = v; fit(); send.disabled = !v.trim(); input.focus(); input.setSelectionRange(v.length, v.length); updateMenu(); renderPreview(); }
function updateMenu() {
  const m = /(?:^|\s)@([a-z-]*)$/i.exec(input.value.slice(0, input.selectionStart));
  const q = m ? m[1].toLowerCase() : null;
  state.menuItems = q === null ? [] : ROLES.filter(id => id.startsWith(q));
  if (!state.menuItems.length) { menu.classList.remove("open"); return; }
  state.menuIdx = Math.min(state.menuIdx, state.menuItems.length - 1);
  const wasOpen = menu.classList.contains("open");
  menu.innerHTML = `<div class="pop-h">Mention a role</div>` + state.menuItems.map((id, k) => {
    const p = member(id);
    return `<button type="button" role="option" aria-selected="${k === state.menuIdx}" data-id="${id}" class="${k === state.menuIdx ? "sel" : ""}">${tile(p)}<b>${esc(p.name)}</b><span class="m mono">${esc(p.model)}</span></button>`;
  }).join("");
  menu.querySelectorAll("button").forEach(b => {
    b.onmousedown = (e) => { e.preventDefault(); pick(b.dataset.id); };
    b.onmousemove = () => { const k = state.menuItems.indexOf(b.dataset.id); if (k !== state.menuIdx) { state.menuIdx = k; menu.querySelectorAll("button").forEach((x, i) => x.classList.toggle("sel", i === k)); } };
  });
  if (!wasOpen) menu.classList.add("open");
}
function pick(id) {
  const pos = input.selectionStart;
  const before = input.value.slice(0, pos).replace(/(^|\s)@[a-z-]*$/i, `$1@${id} `);
  input.value = before + input.value.slice(pos);
  input.setSelectionRange(before.length, before.length);
  menu.classList.remove("open");
  send.disabled = false;
  input.focus();
}
let pvFrame = 0;
function renderPreview() {
  const v = input.value;
  const rich = /[`$*#|>]|\[.+\]\(|^\s*(?:[-•]|\d+[.)])\s/m.test(v) && v.trim();
  $("preview").hidden = !rich;
  if (rich) $("previewBody").innerHTML = render(v);
}
input.addEventListener("input", () => { fit(); send.disabled = !input.value.trim(); updateMenu(); cancelAnimationFrame(pvFrame); pvFrame = requestAnimationFrame(renderPreview); });
input.addEventListener("blur", () => setTimeout(() => menu.classList.remove("open"), 120));
input.addEventListener("keydown", (e) => {
  if (menu.classList.contains("open")) {
    const n = state.menuItems.length;
    if (e.key === "ArrowDown") { e.preventDefault(); state.menuIdx = (state.menuIdx + 1) % n; return updateMenu(); }
    if (e.key === "ArrowUp") { e.preventDefault(); state.menuIdx = (state.menuIdx - 1 + n) % n; return updateMenu(); }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return pick(state.menuItems[state.menuIdx]); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return menu.classList.remove("open"); }
  }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("form").requestSubmit(); }
});
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  setInput("");
  menu.classList.remove("open");
  const mentions = [...text.matchAll(ROLE_RE)].map(m => m[2].toLowerCase());
  if (state.data) {
    state.data.messages = [...(state.data.messages || []), { id: "opt_" + Date.now(), who: "user", text }];
    renderFeed(state.data, true);
  }
  try {
    await fetch("/api/user-message", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MnM-Token": window.__MNM_TOKEN__ || "" },
      body: JSON.stringify({ text, mentions }),
    });
  } catch (err) {}
  poll(true);
};

window.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== input && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); input.focus(); return; }
  if (e.key !== "Escape") return;
  if (closePop()) return;
  if (narrow() && $("side").classList.contains("open")) return closeSide();
  if (state.view.kind !== "runs") show({ kind: "runs" }, "back");
});
window.addEventListener("resize", closePop);

/* ---------- Polling ---------- */
async function poll(force) {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    const sig = JSON.stringify([d.title, d.messages, d.typing, d.ledger, d.agents]);
    if (!force && sig === state.sig) return;
    const first = !state.sig;
    state.sig = sig;
    state.data = d;
    if (first) {
      const v = new URLSearchParams(location.search).get("view") || "";
      const [kind, id] = v.split(":");
      if (kind === "run" && id) state.view = { kind: "run", id };
      else if (kind === "agent" && id) state.view = { kind: "agent", id };
      else if (kind === "evidence" && id) state.view = { kind: "evidence", msg: id };
      if (v && v !== "runs") setTimeout(openSide);
      if (kind === "team") setTimeout(() => openPop($("teamBtn"), teamPop()));
    }
    renderHeader(d);
    renderTyping(d);
    renderFeed(d, first);
    const keep = $("sideBody").scrollTop;
    renderSide(null);
    $("sideBody").scrollTop = keep;
    if (!$("pop").hidden && popAnchor === $("teamBtn")) $("pop").innerHTML = teamPop();
  } catch (e) {}
}
$("katexJs")?.addEventListener("load", () => { poll(true); renderPreview(); });
poll(true);
setInterval(() => poll(false), 1000);
</script>
</body>
</html>
"""


def read_state(state_dir: Path, ledger_path: Optional[Path]):
    meta_file = state_dir / "meta.json"
    meta = {"title": "MnM"}
    if meta_file.exists():
        try:
            meta.update(json.loads(meta_file.read_text(encoding="utf-8")))
        except Exception:
            pass

    msgs = []
    msg_file = state_dir / "messages.jsonl"
    if msg_file.exists():
        for line in msg_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                msgs.append(json.loads(line))
            except Exception:
                pass

    typing = []
    typing_file = state_dir / "typing.json"
    if typing_file.exists():
        try:
            tdata = json.loads(typing_file.read_text(encoding="utf-8"))
            now = time.time()
            typing = [who for who, ts in tdata.items() if (now - float(ts)) < 120.0]
        except Exception:
            pass

    agents = {}
    agents_file = state_dir / "agents.json"
    if agents_file.exists():
        try:
            agents = json.loads(agents_file.read_text(encoding="utf-8"))
        except Exception:
            pass

    ledger = None
    lp = ledger_path or (Path(meta["ledger_file"]) if meta.get("ledger_file") else None)
    if lp and lp.exists():
        lmeta_file = Path(str(lp) + ".meta.json")
        lmeta = {"metric": "metric", "goal": "min"}
        if lmeta_file.exists():
            try:
                lmeta.update(json.loads(lmeta_file.read_text(encoding="utf-8")))
            except Exception:
                pass
        try:
            rows = read_rows(str(lp))
        except Exception:
            rows = []
        goal = lmeta.get("goal", "min")
        by_scale, best = select_champions(rows, goal)
        ledger = {
            "metric": lmeta.get("metric", "metric"),
            "goal": goal,
            "rows": rows,
            "best": best,
            "best_by_scale": by_scale,
        }

    return {
        "title": meta.get("title", "MnM"),
        "members": MEMBERS,
        "agents": agents,
        "messages": msgs,
        "typing": typing,
        "ledger": ledger,
    }


def make_handler(state_dir: Path, ledger_path: Optional[Path], server_ref: list, token: str, require_token_all: bool):
    rendered_html = HTML_PAGE.replace(
        "<script>",
        f"<script>window.__MNM_TOKEN__ = {json.dumps(token)};\n",
        1,
    ).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self, strict: bool) -> bool:
            if not strict:
                return True
            hdr = self.headers.get("X-MnM-Token", "")
            return bool(hdr) and secrets.compare_digest(hdr, token)

        def do_GET(self):
            parsed = urlparse(self.path)
            if parsed.path in ("/", "/index.html"):
                self._send(200, rendered_html, "text/html; charset=utf-8")
                return
            if parsed.path == "/api/state":
                payload = json.dumps(read_state(state_dir, ledger_path)).encode("utf-8")
                self._send(200, payload, "application/json; charset=utf-8")
                return
            self._send(404, b"Not found", "text/plain")

        def do_POST(self):
            parsed = urlparse(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception:
                data = {}

            if parsed.path == "/api/user-message":
                if not self._authorized(require_token_all):
                    self._send(403, b'{"error":"forbidden"}', "application/json")
                    return
                text = str(data.get("text", "")).strip()
                if text:
                    mentions = data.get("mentions") or [
                        m.lower() for m in MENTION_RE.findall(text)
                    ]
                    msg = {
                        "id": f"u_{int(time.time()*1000)}",
                        "who": "user",
                        "text": text,
                        "time": time.strftime("%H:%M", time.localtime()),
                        "provenance": "direct",
                    }
                    if data.get("reply_to"):
                        msg["reply_to"] = str(data["reply_to"])
                    if mentions:
                        msg["mentions"] = mentions
                    with open(state_dir / "messages.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(msg) + "\n")
                    with open(state_dir / "user_inbox.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(msg) + "\n")
                self._send(200, b'{"ok":true}', "application/json")
                return

            if parsed.path == "/api/shutdown":
                if not self._authorized(True):
                    self._send(403, b'{"error":"forbidden"}', "application/json")
                    return
                self._send(200, b'{"ok":true}', "application/json")
                threading.Thread(target=server_ref[0].shutdown, daemon=True).start()
                return

            self._send(404, b"Not found", "text/plain")

    return Handler


def main():
    p = argparse.ArgumentParser(description="MnM local console (chat + run ledger)")
    p.add_argument("--dir", default=".mnm", help="State directory")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--bind", default="127.0.0.1", help="Host interface to bind")
    p.add_argument("--ledger", default=None, help="Optional path to experiments.tsv")
    args = p.parse_args()

    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    ledger_path = Path(args.ledger).resolve() if args.ledger else None

    server_ref = []
    token = secrets.token_urlsafe(18)
    require_token_all = args.bind not in ("127.0.0.1", "localhost", "::1")
    port = args.port
    httpd = None
    for candidate in range(port, port + 40):
        try:
            httpd = ThreadingHTTPServer(
                (args.bind, candidate),
                make_handler(state_dir, ledger_path, server_ref, token, require_token_all),
            )
            port = candidate
            break
        except OSError:
            continue
    if httpd is None:
        print("ERROR: Could not bind any localhost port.", file=sys.stderr)
        sys.exit(1)

    server_ref.append(httpd)
    display_host = "127.0.0.1" if args.bind == "0.0.0.0" else args.bind
    info = {
        "url": f"http://{display_host}:{port}",
        "bind": args.bind,
        "port": port,
        "pid": os.getpid(),
        "state_dir": str(state_dir),
        "token": token,
    }
    (state_dir / "server.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    print(f"MnM live at {info['url']} (pid={info['pid']})", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
