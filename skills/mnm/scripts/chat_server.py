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
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js" crossorigin="anonymous"></script>
<style>
  :root {
    --bg: #0d0e10;
    --raised: #15161a;
    --sheet: #18191d;
    --text: #e4e6ea;
    --muted: #8b9098;
    --faint: #5f646c;
    --line: #24262b;
    --line-strong: #33363c;
    --code: #1d1f24;
    --link: #5b9dff;
    --good: #4cb782;
    --warn: #d9a54a;
    --bad: #e5675c;
    --mono: ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace;
  }
  [data-theme="light"] {
    --bg: #ffffff;
    --raised: #f6f7f8;
    --sheet: #ffffff;
    --text: #1b1d21;
    --muted: #616670;
    --faint: #8a8f98;
    --line: #e7e8eb;
    --line-strong: #d5d7dc;
    --code: #f1f2f4;
    --link: #1f6fe5;
    --good: #23854f;
    --warn: #9a6a12;
    --bad: #c23b30;
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; height: 100%; overflow: hidden;
    font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--text);
    -webkit-font-smoothing: antialiased;
  }
  ::selection { background: color-mix(in srgb, var(--link) 30%, transparent); }
  :focus-visible { outline: 2px solid var(--link); outline-offset: 1px; }
  button { font: inherit; color: inherit; }
  .mono { font-family: var(--mono); font-size: 12px; }

  .app { position: relative; height: 100vh; display: flex; flex-direction: column; }
  .feed > *, .compose form, .compose .hint { max-width: 760px; margin-inline: auto; }

  /* Header */
  .bar { flex-shrink: 0; display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .title { flex: 1; min-width: 0; }
  .title h1 { margin: 0; font-size: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .title p { margin: 0; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .best { flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; line-height: 1.25; }
  .best span { color: var(--muted); }
  .best b { font-size: 16px; font-weight: 600; color: var(--good); }
  .btn {
    flex-shrink: 0; height: 32px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 6px;
    background: var(--raised); cursor: pointer; font-size: 14px;
  }
  .btn:hover { border-color: var(--faint); }

  /* Feed */
  .feed { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 4px 0 12px; }
  .feed::-webkit-scrollbar { width: 8px; }
  .feed::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 4px; border: 2px solid var(--bg); }
  .feed::-webkit-scrollbar-button { display: none; }
  .divider { margin: 12px 16px 4px; color: var(--faint); font-size: 12px; }

  .msg { padding: 12px 16px; border-top: 1px solid var(--line); }
  .msg:first-child { border-top: 0; }
  .msg.me { background: var(--raised); }
  .sig { display: flex; align-items: center; gap: 8px; min-width: 0; height: 18px; }
  .sig .logo { width: 16px; height: 16px; flex-shrink: 0; display: grid; place-items: center; color: var(--text); }
  .sig .logo svg { width: 16px; height: 16px; display: block; }
  .sig .logo.watch { color: var(--warn); }
  .sig .logo.badge { border-radius: 4px; background: var(--line-strong); font: 600 10px/1 var(--mono); }
  .sig .role { font-weight: 600; font-size: 14px; border: 0; background: none; padding: 0; cursor: pointer; }
  .sig .role:hover { text-decoration: underline; text-underline-offset: 2px; }
  .sig .model { color: var(--muted); font-size: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sig time { margin-left: auto; color: var(--faint); flex-shrink: 0; }

  .body { margin-top: 4px; overflow-wrap: anywhere; }
  .body p { margin: 0; }
  .body p + p, .body p + ul, .body ul + p, .body pre + p { margin-top: 4px; }
  .body ul { margin: 4px 0 0; padding-left: 18px; }
  .body li + li { margin-top: 2px; }
  .body code { font: 12.5px var(--mono); color: var(--text); }
  .msg.watch .body code { color: var(--warn); }
  .body pre { margin: 6px 0 0; padding: 8px 10px; background: var(--code); border: 1px solid var(--line); border-radius: 6px; overflow-x: auto; }
  .body pre code { background: none; padding: 0; font-size: 12px; white-space: pre; }
  .math-block { margin: 6px 0 0; overflow-x: auto; }
  .mention { color: var(--link); cursor: pointer; }
  .quote { margin-top: 4px; padding-left: 8px; border-left: 2px solid var(--line-strong); color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .refs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 8px; }
  .chip {
    display: inline-flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px;
    border: 1px solid var(--line-strong); border-radius: 6px; background: var(--raised); cursor: pointer; color: var(--text);
  }
  .chip:hover { border-color: var(--link); }
  .chip .v { color: var(--muted); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); flex-shrink: 0; }
  .dot.keep { background: var(--good); }
  .dot.revert { background: var(--bad); }
  .dot.open { background: var(--warn); }
  .ref { height: 28px; border: 0; background: none; padding: 0; cursor: pointer; color: var(--muted); font-size: 12px; }
  .ref:hover { color: var(--text); text-decoration: underline; text-underline-offset: 2px; }
  .typing { display: inline-flex; gap: 4px; margin-top: 8px; }
  .typing i { width: 5px; height: 5px; border-radius: 50%; background: var(--muted); animation: typing-pulse 1.2s infinite ease-in-out; }
  .typing i:nth-child(2) { animation-delay: 0.15s; }
  .typing i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes typing-pulse { 0%, 60%, 100% { opacity: 0.3; } 30% { opacity: 1; } }
  .empty { padding: 40px 24px; text-align: center; color: var(--muted); }
  .empty p { margin: 0 auto; max-width: 280px; }

  /* Composer */
  .compose { flex-shrink: 0; position: relative; padding: 12px 16px; border-top: 1px solid var(--line); }
  .compose form { display: flex; align-items: flex-end; gap: 8px; }
  .compose textarea {
    flex: 1; min-width: 0; min-height: 36px; max-height: 140px; resize: none; padding: 8px 10px;
    border: 1px solid var(--line-strong); border-radius: 8px; background: var(--raised); color: var(--text);
    font: inherit; line-height: 1.4; outline: none;
  }
  .compose textarea:focus { border-color: var(--link); }
  .compose textarea::placeholder { color: var(--faint); }
  .send {
    width: 36px; height: 36px; flex-shrink: 0; border: 0; border-radius: 8px; cursor: pointer;
    background: var(--link); color: #fff; display: grid; place-items: center;
  }
  .send:disabled { background: var(--line-strong); color: var(--faint); cursor: default; }
  .hint { margin: 8px 0 0; color: var(--muted); font-size: 12px; }
  .menu {
    position: absolute; left: 16px; right: 16px; bottom: calc(100% - 4px); display: none;
    background: var(--sheet); border: 1px solid var(--line-strong); border-radius: 8px; padding: 4px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.2);
  }
  .menu.open { display: block; }
  .menu button { width: 100%; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 0; border-radius: 5px; background: none; cursor: pointer; text-align: left; }
  .menu button.sel, .menu button:hover { background: var(--code); }
  .menu .logo { width: 16px; height: 16px; display: grid; place-items: center; }
  .menu .logo svg { width: 16px; height: 16px; }
  .menu .logo.badge { border-radius: 4px; background: var(--line-strong); font: 600 10px/1 var(--mono); }
  .menu b { font-weight: 600; font-size: 13px; }
  .menu span { margin-left: auto; color: var(--muted); }

  /* Sheet */
  .scrim { position: absolute; inset: 0; z-index: 20; background: rgba(0,0,0,0.4); opacity: 0; pointer-events: none; transition: opacity 0.18s ease; }
  .scrim.open { opacity: 1; pointer-events: auto; }
  .sheet {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 21; max-height: 85%;
    display: flex; flex-direction: column; background: var(--sheet); border-top: 1px solid var(--line-strong);
    border-radius: 12px 12px 0 0; transform: translateY(100%); visibility: hidden;
    transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), visibility 0s linear 0.22s;
    box-shadow: 0 -8px 28px rgba(0,0,0,0.25);
  }
  .sheet.open { transform: none; visibility: visible; transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1); }
  .sheet-head { flex-shrink: 0; display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .sheet-head h2 { flex: 1; margin: 0; font-size: 14px; font-weight: 600; min-width: 0; }
  .icon-btn { width: 28px; height: 28px; border: 0; border-radius: 6px; background: none; cursor: pointer; color: var(--muted); display: grid; place-items: center; }
  .icon-btn:hover { background: var(--code); color: var(--text); }
  .sheet-body { overflow-y: auto; padding: 16px 16px 24px; }

  .facts { margin: 0; display: grid; grid-template-columns: 96px 1fr; gap: 8px 12px; }
  .facts dt { color: var(--muted); }
  .facts dd { margin: 0; overflow-wrap: anywhere; }
  .facts dd.num { font-family: var(--mono); font-size: 12.5px; }
  .facts dd.bad { color: var(--bad); }
  .lead { margin: 0 0 14px; }
  .label { margin: 16px 0 4px; color: var(--muted); font-size: 12px; }
  .actions { display: flex; gap: 8px; margin-top: 18px; }
  .actions .btn { height: 32px; }
  .actions .btn.primary { background: var(--link); border-color: var(--link); color: #fff; }

  .runs { list-style: none; margin: -16px -16px 0; padding: 0; }
  .runs li { padding: 12px 16px; border-top: 1px solid var(--line); cursor: pointer; }
  .runs li:first-child { border-top: 0; }
  .runs li:hover { background: var(--raised); }
  .run-top { display: flex; align-items: baseline; gap: 8px; }
  .run-top .id { font-weight: 600; }
  .run-top .val { margin-left: auto; }
  .run-hyp { color: var(--muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .run-alarm { color: var(--bad); margin-top: 2px; font-size: 12px; }
  .tag { font-size: 12px; color: var(--muted); }
  .tag.keep { color: var(--good); }
  .tag.revert { color: var(--bad); }
  .tag.best { color: var(--good); border: 1px solid currentColor; border-radius: 4px; padding: 0 4px; line-height: 16px; }

  .prefs { display: flex; align-items: center; gap: 6px; margin: 16px -16px -24px; padding: 12px 16px; border-top: 1px solid var(--line); color: var(--muted); }
  .prefs span { margin-right: auto; }
  .prefs button { height: 26px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 6px; background: none; cursor: pointer; font-size: 12px; }
  .prefs button.on { border-color: var(--link); color: var(--link); }

  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<div class="app">
  <header class="bar">
    <div class="title"><h1 id="title">MnM</h1><p id="status">No runs yet</p></div>
    <div class="best" id="best" hidden><span class="mono" id="bestLabel"></span><b class="mono" id="bestVal"></b></div>
    <button class="btn" id="runsBtn" type="button">Runs</button>
  </header>

  <main class="feed" id="feed" aria-live="polite"></main>

  <div class="compose">
    <div class="menu" id="menu" role="listbox"></div>
    <form id="form">
      <textarea id="input" rows="1" placeholder="Message the team" autocomplete="off" aria-label="Message"></textarea>
      <button class="send" id="send" type="submit" aria-label="Send" disabled>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m5 12l7-7l7 7m-7 7V5"/></svg>
      </button>
    </form>
    <p class="hint">Enter to send · @ to mention</p>
  </div>

  <div class="scrim" id="scrim"></div>
  <section class="sheet" id="sheet" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
    <div class="sheet-head">
      <h2 id="sheetTitle"></h2>
      <button class="icon-btn" id="sheetClose" type="button" aria-label="Close">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="sheet-body" id="sheetBody"></div>
  </section>
</div>

<script>
const PEOPLE = ["builder", "scout", "reviewer", "questioner"];
const ROLE_RE = /(^|\s)@(builder|scout|reviewer|questioner)\b/gi;
const state = { data: null, sig: "", menuIdx: 0, menuItems: [] };
const $ = (id) => document.getElementById(id);

const P = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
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

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function fmtTokens(n) {
  n = Number(n || 0);
  return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n);
}
function fmtNum(v) { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) ? n.toFixed(4) : "—"; }

/* Who said it: role, model and provider logo. */
function member(id, msg) {
  const d = state.data || {};
  const m = d.members?.[id] || { name: id, role: "" };
  const live = d.agents?.[id] || {};
  const model = (msg && msg.source_model) || live.model || m.default_model || "";
  const provider = live.provider || m.default_provider || "";
  const key = providerKey(model) || providerKey(provider);
  return {
    id, name: m.name || id, role: m.role || "", model, provider,
    providerName: key ? LOGOS[key].name : provider,
    key,
    task: live.task || m.default_task || "",
    status: (d.typing || []).includes(id) ? "working" : (live.status || "idle"),
    tokens: Number(live.tokens || (Number(live.tokens_in || 0) + Number(live.tokens_out || 0)) || 0),
  };
}
function logo(p) {
  if (p.id === "watchdog") return `<span class="logo watch" title="ledger.py, no model">${WATCH_SVG}</span>`;
  if (p.id === "user") return `<span class="logo">${USER_SVG}</span>`;
  if (p.key) return `<span class="logo" title="${esc(LOGOS[p.key].name)}">${LOGOS[p.key].svg}</span>`;
  return `<span class="logo badge" aria-hidden="true">${esc((p.provider || p.name || "?").trim().charAt(0).toUpperCase())}</span>`;
}
/* The signature line: logo · Role · model. Used on messages, the agent sheet and the @ menu. */
function sigLine(p, time) {
  const model = p.id === "watchdog" ? "ledger.py" : p.id === "user" ? "" : p.model;
  return `<div class="sig">${logo(p)}<button class="role" data-agent="${esc(p.id)}" type="button">${esc(p.name)}</button>${model ? `<span class="model mono">${esc(model)}</span>` : ""}${time ? `<time class="mono">${esc(time)}</time>` : ""}</div>`;
}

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
  s = s.replace(ROLE_RE, (_, pre, id) => `${pre}<span class="mention" data-agent="${id.toLowerCase()}">@${id}</span>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[+i]);
}
function render(text) {
  const out = [];
  for (const part of String(text || "").split(/(```[\w-]*\n[\s\S]*?```|\$\$[\s\S]*?\$\$)/g)) {
    if (!part) continue;
    if (part.startsWith("```")) {
      out.push(`<pre><code>${esc(part.replace(/^```[\w-]*\n?/, "").replace(/\n?```$/, ""))}</code></pre>`);
    } else if (part.startsWith("$$")) {
      out.push(`<div class="math-block">${math(part.slice(2, -2), true)}</div>`);
    } else {
      let list = false;
      for (const raw of part.split("\n")) {
        const t = raw.trim();
        if (!t) continue;
        if (/^[-•]\s+/.test(t)) {
          if (!list) { out.push("<ul>"); list = true; }
          out.push(`<li>${inline(t.replace(/^[-•]\s+/, ""))}</li>`);
        } else {
          if (list) { out.push("</ul>"); list = false; }
          out.push(`<p>${inline(t)}</p>`);
        }
      }
      if (list) out.push("</ul>");
    }
  }
  return out.join("");
}

/* ---------- Header ---------- */
function renderHeader(d) {
  $("title").textContent = d.title || "MnM";
  document.title = (d.title ? d.title + " · " : "") + "MnM — Make No Mistake";
  const L = d.ledger;
  const n = L ? L.rows.length : 0;
  $("status").textContent = n ? `${n} run${n === 1 ? "" : "s"} · ${L.goal === "min" ? "lower" : "higher"} is better` : "No runs yet";
  $("best").hidden = !(L && L.best);
  if (L && L.best) {
    $("bestLabel").textContent = `best ${L.metric}`;
    $("bestVal").textContent = fmtNum(L.best.metric_val);
  }
}

/* ---------- Feed ---------- */
function runRow(id) { return (state.data?.ledger?.rows || []).find(r => r.exp_id === id); }
function decisionClass(d) {
  d = String(d || "");
  return d === "KEEP" || d === "BASELINE" ? "keep" : /REVERT|CRASH|BLOCKED/.test(d) ? "revert" : "open";
}
function runChip(id, msgId) {
  const r = runRow(id);
  return `<button class="chip mono" data-exp="${esc(id)}" data-msg="${esc(msgId || "")}" type="button" title="${r ? esc((r.decision || "").toLowerCase()) : "not logged yet"}"><i class="dot ${r ? decisionClass(r.decision) : ""}"></i>${esc(id)}${r ? `<span class="v">${fmtNum(r.metric_val)}</span>` : ""}</button>`;
}
function renderFeed(d, stick) {
  const feed = $("feed");
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
  const msgs = (d.messages || []).filter(m => m.text);
  if (!msgs.length && !(d.typing || []).length) {
    feed.innerHTML = `<div class="empty"><p>No messages yet. The team posts here as it works, and you can write to them below.</p></div>`;
    return;
  }
  const byId = Object.fromEntries(msgs.map(m => [m.id, m]));
  // Consecutive messages from one sender form one entry: one signature line, one set of run links.
  const groups = [];
  for (const m of msgs) {
    const last = groups[groups.length - 1];
    if (last && last.who === m.who && m.who !== "system" && !m.reply_to) last.items.push(m);
    else groups.push({ who: m.who, items: [m] });
  }
  const html = [];
  for (const g of groups) {
    if (g.who === "system") { g.items.forEach(m => html.push(`<div class="divider">${esc(m.text)}</div>`)); continue; }
    const head = g.items[0];
    const p = member(g.who, head);
    const q = head.reply_to && byId[head.reply_to]
      ? `<div class="quote">${esc(member(byId[head.reply_to].who).name)}: ${esc(String(byId[head.reply_to].text).replace(/[`*_$]/g, "").slice(0, 90))}</div>` : "";
    const exps = [...new Set(g.items.map(m => m.exp_id).filter(Boolean))];
    const ev = [...g.items].reverse().find(m => m.evidence || m.artifact);
    const refs = exps.map(id => runChip(id, (g.items.find(m => m.exp_id === id) || {}).id));
    if (ev) refs.push(`<button class="ref" data-msg="${esc(ev.id)}"${ev.exp_id ? ` data-exp="${esc(ev.exp_id)}"` : ""} type="button">Evidence</button>`);
    const cls = g.who === "user" ? " me" : g.who === "watchdog" ? " watch" : "";
    html.push(`<article class="msg${cls}">${sigLine(p, head.time)}${q}<div class="body">${g.items.map(m => render(m.text)).join("")}</div>${refs.length ? `<div class="refs">${refs.join("")}</div>` : ""}</article>`);
  }
  for (const who of d.typing || []) {
    const p = member(who);
    html.push(`<article class="msg">${sigLine(p, "")}<div class="typing" aria-label="${esc(p.name)} is working"><i></i><i></i><i></i></div></article>`);
  }
  feed.innerHTML = html.join("");
  if (stick || nearBottom) feed.scrollTop = feed.scrollHeight;
}

$("feed").addEventListener("click", (e) => {
  const a = e.target.closest("[data-agent]");
  if (a) return openAgent(a.dataset.agent);
  const r = e.target.closest(".ref");
  if (r) return openEvidence(r.dataset.msg, r.dataset.exp);
  const c = e.target.closest(".chip");
  if (c) return openEvidence(c.dataset.msg, c.dataset.exp);
});

/* ---------- Sheet ---------- */
let lastFocus = null;
function openSheet(title, body) {
  lastFocus = document.activeElement;
  $("sheetTitle").innerHTML = title;
  $("sheetBody").innerHTML = body;
  $("scrim").classList.add("open");
  $("sheet").classList.add("open");
  $("sheetClose").focus();
}
function closeSheet() {
  if (!$("sheet").classList.contains("open")) return;
  $("scrim").classList.remove("open");
  $("sheet").classList.remove("open");
  if (lastFocus) lastFocus.focus();
}
$("scrim").onclick = closeSheet;
$("sheetClose").onclick = closeSheet;

function openAgent(id) {
  const p = member(id);
  if (id === "user") return;
  const watch = id === "watchdog";
  openSheet(sigLine(p, ""), `
    <p class="lead">${esc(p.role)}</p>
    <dl class="facts">
      ${watch ? `<dt>Source</dt><dd>Alarms from <code>ledger.py</code></dd><dt>Cost</dt><dd>No model, 0 tokens</dd>` : `
      <dt>Provider</dt><dd>${esc(p.providerName || "—")}</dd>
      <dt>Model</dt><dd class="num">${esc(p.model || "—")}</dd>
      <dt>Tokens</dt><dd class="num">${fmtTokens(p.tokens)}</dd>
      <dt>Status</dt><dd>${esc(p.status)}</dd>
      <dt>Doing</dt><dd>${esc(p.task || "—")}</dd>`}
    </dl>
    ${watch ? "" : `<div class="actions"><button class="btn primary" id="mentionBtn" type="button">Message ${esc(p.name)}</button></div>`}`);
  const b = $("mentionBtn");
  if (b) b.onclick = () => { closeSheet(); setInput(`@${id} `); };
}

function runFacts(row) {
  const L = state.data?.ledger || {};
  const gap = row.train_val ? Math.abs(Number(row.metric_val) - Number(row.train_val)).toFixed(4) : null;
  const alarm = row.alarms && row.alarms !== "OK" ? row.alarms.replace(/_/g, " ").toLowerCase() : "";
  return `<dl class="facts">
    <dt>${esc(L.metric || "metric")}</dt><dd class="num">${fmtNum(row.metric_val)}${row.metric_std ? " ± " + fmtNum(row.metric_std) : ""}</dd>
    <dt>Decision</dt><dd>${esc((row.decision || "—").toLowerCase().replace(/_/g, " "))}</dd>
    ${row.train_val ? `<dt>Train</dt><dd class="num">${fmtNum(row.train_val)} (gap ${gap})</dd>` : ""}
    ${row.secondary ? `<dt>Also</dt><dd class="num">${esc(row.secondary)}</dd>` : ""}
    ${row.p_value ? `<dt>p-value</dt><dd class="num">${fmtNum(row.p_value)}</dd>` : ""}
    <dt>Scale</dt><dd>${esc(row.scale || "full")}, ${esc(row.n_seeds || 1)} seed${row.n_seeds == 1 || !row.n_seeds ? "" : "s"}</dd>
    <dt>Time</dt><dd class="num">${Number(row.wall_s || 0).toFixed(1)} s</dd>
    <dt>Leak audit</dt><dd>${row.leak_checked === "yes" ? "passed" : "not run"}</dd>
    ${row.git_sha ? `<dt>Commit</dt><dd class="num">${esc(row.git_sha)}</dd>` : ""}
    ${alarm ? `<dt>Alarms</dt><dd class="bad">${esc(alarm)}</dd>` : ""}
  </dl>`;
}

function openEvidence(msgId, expId) {
  const msg = (state.data?.messages || []).find(m => m.id === msgId);
  const row = expId ? runRow(expId) : null;
  let body = "";
  if (msg && msg.who !== "user") body += `<div style="margin-bottom:12px">${sigLine(member(msg.who, msg), msg.time)}</div>`;
  if (row) body += `<p class="lead">${esc(row.hypothesis)}</p>${runFacts(row)}`;
  else if (expId) body += `<p class="lead"><span class="mono">${esc(expId)}</span> isn't in the ledger yet.</p>`;
  if (msg?.evidence) body += `<div class="label">Evidence</div><p style="margin:0">${esc(msg.evidence)}</p>`;
  if (msg?.artifact) body += `<div class="label">File</div><p style="margin:0"><code class="mono">${esc(msg.artifact)}</code></p>`;
  openSheet(expId ? `<span class="mono">${esc(expId)}</span>` : "Evidence", body);
}

function openRuns() {
  const L = state.data?.ledger;
  let body = "";
  if (!L || !L.rows.length) {
    body = `<p class="lead" style="color:var(--muted)">No runs logged. Runs appear here after <code>ledger.py log</code>.</p>`;
  } else {
    const bestId = L.best?.exp_id;
    body = `<ul class="runs">${[...L.rows].reverse().map(r => {
      const d = r.decision || "";
      const cls = d === "KEEP" || d === "BASELINE" ? "keep" : d.includes("REVERT") || d === "CRASH" ? "revert" : "";
      const alarm = r.alarms && r.alarms !== "OK" ? `<div class="run-alarm mono">${esc(r.alarms.replace(/_/g, " ").toLowerCase())}</div>` : "";
      return `<li data-exp="${esc(r.exp_id)}">
        <div class="run-top"><span class="id mono">${esc(r.exp_id)}</span>${r.exp_id === bestId ? `<span class="tag best">best</span>` : ""}<span class="tag ${cls}">${esc(d.toLowerCase().replace(/_/g, " "))}</span><span class="val mono">${fmtNum(r.metric_val)}</span></div>
        <div class="run-hyp">${esc(r.hypothesis)}</div>${alarm}
      </li>`;
    }).join("")}</ul>`;
  }
  const t = document.documentElement.dataset.theme;
  body += `<div class="prefs"><span>Theme</span><button type="button" data-theme-set="light" class="${t === "light" ? "on" : ""}">Light</button><button type="button" data-theme-set="dark" class="${t === "dark" ? "on" : ""}">Dark</button></div>`;
  openSheet(L ? `Runs <span class="mono" style="color:var(--muted);font-weight:400">${esc(L.metric)}, ${L.goal === "min" ? "lower" : "higher"} is better</span>` : "Runs", body);
  $("sheetBody").querySelectorAll("li[data-exp]").forEach(li => li.onclick = () => openEvidence(null, li.dataset.exp));
  $("sheetBody").querySelectorAll("[data-theme-set]").forEach(b => b.onclick = () => { setTheme(b.dataset.themeSet, true); openRuns(); });
}
$("runsBtn").onclick = openRuns;

function setTheme(t, save) {
  document.documentElement.dataset.theme = t;
  if (save) { try { localStorage.setItem("mnm-theme", t); } catch (e) {} }
}
(function () {
  let saved = null;
  try { saved = localStorage.getItem("mnm-theme"); } catch (e) {}
  setTheme(new URLSearchParams(location.search).get("theme") || saved || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
})();

/* ---------- Composer ---------- */
const input = $("input"), menu = $("menu"), send = $("send");
function fit() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight + 2, 140) + "px"; }
function setInput(v) { input.value = v; fit(); send.disabled = !v.trim(); input.focus(); }
function updateMenu() {
  const m = /(?:^|\s)@([a-z-]*)$/i.exec(input.value.slice(0, input.selectionStart));
  const q = m ? m[1].toLowerCase() : null;
  state.menuItems = q === null ? [] : PEOPLE.filter(id => id.startsWith(q));
  if (!state.menuItems.length) { menu.classList.remove("open"); return; }
  state.menuIdx = Math.min(state.menuIdx, state.menuItems.length - 1);
  menu.innerHTML = state.menuItems.map((id, k) => {
    const p = member(id);
    return `<button type="button" role="option" data-id="${id}" class="${k === state.menuIdx ? "sel" : ""}">${logo(p)}<b>${esc(p.name)}</b><span class="mono">${esc(p.model)}</span></button>`;
  }).join("");
  menu.querySelectorAll("button").forEach(b => b.onmousedown = (e) => { e.preventDefault(); pick(b.dataset.id); });
  menu.classList.add("open");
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
input.addEventListener("input", () => { fit(); send.disabled = !input.value.trim(); updateMenu(); });
input.addEventListener("keydown", (e) => {
  if (menu.classList.contains("open")) {
    const n = state.menuItems.length;
    if (e.key === "ArrowDown") { e.preventDefault(); state.menuIdx = (state.menuIdx + 1) % n; return updateMenu(); }
    if (e.key === "ArrowUp") { e.preventDefault(); state.menuIdx = (state.menuIdx - 1 + n) % n; return updateMenu(); }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return pick(state.menuItems[state.menuIdx]); }
    if (e.key === "Escape") { e.stopPropagation(); return menu.classList.remove("open"); }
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

window.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeSheet(); menu.classList.remove("open"); } });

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
    renderHeader(d);
    renderFeed(d, first);
  } catch (e) {}
}
poll(true);
setInterval(() => poll(false), 800);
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
