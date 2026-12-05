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
    --side-bg: #111215;
    --raised: #17181c;
    --hover: #1c1d22;
    --text: #e4e6ea;
    --muted: #8b9098;
    --faint: #5f646c;
    --line: #24262b;
    --line-strong: #33363c;
    --link: #5b9dff;
    --good: #4cb782;
    --warn: #d9a54a;
    --bad: #e5675c;
    --flash: rgba(91, 157, 255, 0.10);
    --mono: ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace;
    --side-w: 380px;
  }
  [data-theme="light"] {
    --bg: #ffffff;
    --side-bg: #f8f9fa;
    --raised: #f1f2f4;
    --hover: #eceef1;
    --text: #1b1d21;
    --muted: #5f646e;
    --faint: #8a8f98;
    --line: #e7e8eb;
    --line-strong: #d5d7dc;
    --link: #1f6fe5;
    --good: #23854f;
    --warn: #9a6a12;
    --bad: #c23b30;
    --flash: rgba(31, 111, 229, 0.08);
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; height: 100%; overflow: hidden;
    font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--text);
    -webkit-font-smoothing: antialiased;
  }
  @media (min-width: 1400px) { html, body { font-size: 15px; } }
  ::selection { background: color-mix(in srgb, var(--link) 30%, transparent); }
  :focus-visible { outline: 2px solid var(--link); outline-offset: 1px; }
  button { font: inherit; color: inherit; }
  .mono { font-family: var(--mono); font-size: 0.86em; }

  /* Layout: chat column + side panel. The side panel is a fixed column when wide, a drawer when narrow. */
  .app { height: 100vh; display: flex; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .col { width: 100%; max-width: 720px; margin: 0 auto; padding: 0 20px; }

  .bar { flex-shrink: 0; border-bottom: 1px solid var(--line); }
  .bar .col { display: flex; align-items: center; gap: 12px; height: 60px; }
  .title { flex: 1; min-width: 0; }
  .title h1 { margin: 0; font-size: 1.07rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .title p { margin: 0; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .btn {
    flex-shrink: 0; height: 32px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 6px;
    background: var(--raised); cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
  }
  .btn:hover { background: var(--hover); }
  .btn.primary { background: var(--link); border-color: var(--link); color: #fff; }
  .btn.primary:hover { filter: brightness(1.08); }
  .btn .mono { color: var(--good); font-weight: 600; }

  /* Feed */
  .feed { flex: 1; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
  .feed::-webkit-scrollbar, .side-body::-webkit-scrollbar { width: 10px; }
  .feed::-webkit-scrollbar-thumb, .side-body::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 5px; border: 3px solid transparent; background-clip: content-box; }
  .feed .col { padding-top: 8px; padding-bottom: 8px; }
  .divider { margin: 16px 0 4px; color: var(--faint); font-size: 12px; }

  .msg { padding: 16px 0; border-top: 1px solid var(--line); transition: background-color 0.6s ease; }
  .msg:first-child { border-top: 0; }
  .msg.flash { background: var(--flash); }
  .msg.me .body { color: var(--text); }
  .sig { display: flex; align-items: center; gap: 8px; min-width: 0; height: 20px; }
  .logo { width: 16px; height: 16px; flex-shrink: 0; display: grid; place-items: center; color: var(--text); }
  .logo svg { width: 16px; height: 16px; display: block; }
  .logo.watch { color: var(--warn); }
  .logo.badge { border-radius: 4px; background: var(--line-strong); font: 600 10px/1 var(--mono); }
  .sig .role { font-weight: 600; border: 0; background: none; padding: 0; cursor: pointer; }
  .sig .role:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sig .model { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sig time { margin-left: auto; color: var(--faint); flex-shrink: 0; }

  .body { margin-top: 8px; overflow-wrap: anywhere; }
  .body p { margin: 0; }
  .body p + p, .body p + ul, .body ul + p, .body pre + p, .body p + pre { margin-top: 8px; }
  .body ul { margin: 4px 0 0; padding-left: 20px; }
  .body li + li { margin-top: 2px; }
  .body code { font-family: var(--mono); font-size: 0.9em; }
  .msg.watch .body code { color: var(--warn); }
  .body pre { margin: 8px 0 0; padding: 8px 12px; background: var(--raised); border: 1px solid var(--line); border-radius: 6px; overflow-x: auto; }
  .body pre code { font-size: 12px; white-space: pre; }
  .math-block { margin: 6px 0 0; overflow-x: auto; }
  .mention { color: var(--link); cursor: pointer; }
  .quote { margin-top: 6px; padding-left: 8px; border-left: 2px solid var(--line-strong); color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .refs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
  .chip {
    display: inline-flex; align-items: center; gap: 8px; height: 28px; padding: 0 10px;
    border: 1px solid var(--line-strong); border-radius: 6px; background: var(--raised); cursor: pointer;
  }
  .chip:hover, .chip.on { border-color: var(--link); }
  .chip .v { color: var(--muted); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); flex-shrink: 0; }
  .dot.keep { background: var(--good); }
  .dot.revert { background: var(--bad); }
  .dot.open { background: var(--warn); }
  .link-btn { height: 28px; padding: 0 4px; border: 0; background: none; cursor: pointer; color: var(--muted); }
  .link-btn:hover, .link-btn.on { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }

  .typing { display: inline-flex; gap: 4px; margin-top: 10px; }
  .typing i { width: 5px; height: 5px; border-radius: 50%; background: var(--muted); animation: typing-pulse 1.2s infinite ease-in-out; }
  .typing i:nth-child(2) { animation-delay: 0.15s; }
  .typing i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes typing-pulse { 0%, 60%, 100% { opacity: 0.3; } 30% { opacity: 1; } }
  .empty { padding: 64px 0; text-align: center; color: var(--muted); }

  /* Composer */
  .compose { flex-shrink: 0; border-top: 1px solid var(--line); }
  .compose .col { position: relative; padding-top: 12px; padding-bottom: 16px; }
  .compose form { display: flex; align-items: flex-end; gap: 8px; }
  .compose textarea {
    flex: 1; min-width: 0; height: 40px; max-height: 160px; resize: none; padding: 9px 12px;
    border: 1px solid var(--line-strong); border-radius: 8px; background: var(--raised); color: var(--text);
    font: inherit; line-height: 1.4; outline: none;
  }
  .compose textarea:focus { border-color: var(--link); }
  .compose textarea::placeholder { color: var(--faint); }
  .send { width: 40px; height: 40px; flex-shrink: 0; border: 0; border-radius: 8px; cursor: pointer; background: var(--link); color: #fff; display: grid; place-items: center; }
  .send:disabled { background: var(--raised); color: var(--faint); cursor: default; border: 1px solid var(--line-strong); }
  .hint { margin: 8px 0 0; color: var(--muted); font-size: 12px; }
  .menu {
    position: absolute; left: 20px; right: 68px; bottom: calc(100% - 4px); display: none;
    background: var(--side-bg); border: 1px solid var(--line-strong); border-radius: 8px; padding: 4px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.25);
  }
  .menu.open { display: block; }
  .menu button { width: 100%; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 8px; border: 0; border-radius: 5px; background: none; cursor: pointer; text-align: left; }
  .menu button.sel, .menu button:hover { background: var(--hover); }
  .menu b { font-weight: 600; }
  .menu span { margin-left: auto; color: var(--muted); }

  /* Side panel */
  .side { width: var(--side-w); flex-shrink: 0; display: flex; flex-direction: column; background: var(--side-bg); border-left: 1px solid var(--line); }
  .side-head { flex-shrink: 0; display: flex; align-items: center; gap: 8px; height: 60px; padding: 0 12px 0 20px; border-bottom: 1px solid var(--line); }
  .side-head h2 { flex: 1; margin: 0; font-size: 1rem; font-weight: 600; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .icon-btn { width: 32px; height: 32px; flex-shrink: 0; border: 0; border-radius: 6px; background: none; cursor: pointer; color: var(--muted); display: grid; place-items: center; }
  .icon-btn:hover { background: var(--hover); color: var(--text); }
  .icon-btn[hidden] { display: none; }
  .side-body { flex: 1; overflow-y: auto; padding: 4px 0 24px; }
  .sect { padding: 16px 20px; border-bottom: 1px solid var(--line); }
  .sect:last-child { border-bottom: 0; }
  .sect h3 { margin: 0 0 12px; font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .big { font: 600 28px/1.1 var(--mono); color: var(--good); }
  .sub { margin-top: 4px; color: var(--muted); }
  .lead { margin: 0; }

  .rows { list-style: none; margin: 0 -12px; padding: 0; }
  .rows li > button {
    width: 100%; display: grid; gap: 2px; padding: 8px 12px; border: 0; border-radius: 6px; background: none;
    cursor: pointer; text-align: left;
  }
  .rows li > button:hover { background: var(--hover); }
  .row-top { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .row-top .id { font-weight: 600; }
  .row-top .right { margin-left: auto; flex-shrink: 0; }
  .row-sub { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-left: 16px; }
  .rows.team .row-sub { padding-left: 24px; }
  .tag { font-size: 12px; color: var(--muted); }
  .tag.best { color: var(--good); border: 1px solid currentColor; border-radius: 4px; padding: 0 4px; line-height: 16px; }

  .facts { margin: 0; display: grid; grid-template-columns: 104px 1fr; gap: 8px 12px; }
  .facts dt { color: var(--muted); }
  .facts dd { margin: 0; overflow-wrap: anywhere; }
  .facts dd.num { font-family: var(--mono); font-size: 0.93em; }
  .alarms { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .alarms li { font: 0.9em/1.4 var(--mono); color: var(--warn); }
  .quiet { color: var(--muted); }
  .thread { display: grid; gap: 4px; margin: 0 -12px; }
  .thread button { display: grid; gap: 4px; padding: 8px 12px; border: 0; border-radius: 6px; background: none; cursor: pointer; text-align: left; }
  .thread button:hover { background: var(--hover); }
  .thread .excerpt { color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .actions { display: flex; gap: 8px; margin-top: 16px; }
  .seg { display: inline-flex; border: 1px solid var(--line-strong); border-radius: 6px; overflow: hidden; }
  .seg button { height: 28px; padding: 0 12px; border: 0; background: none; cursor: pointer; color: var(--muted); }
  .seg button.on { background: var(--line-strong); color: var(--text); }
  .prefs { display: flex; align-items: center; justify-content: space-between; color: var(--muted); }

  .scrim { display: none; }
  .only-narrow { display: none; }

  @media (max-width: 959px) {
    .only-narrow { display: inline-flex; }
    .col { padding: 0 16px; }
    .menu { left: 16px; right: 64px; }
    .side {
      position: fixed; top: 0; right: 0; bottom: 0; z-index: 21; width: min(420px, 100%);
      transform: translateX(100%); visibility: hidden;
      transition: transform 0.2s cubic-bezier(0.2, 0, 0, 1), visibility 0s linear 0.2s;
      box-shadow: -12px 0 32px rgba(0,0,0,0.25);
    }
    .side.open { transform: none; visibility: visible; transition: transform 0.2s cubic-bezier(0.2, 0, 0, 1); }
    .scrim { display: block; position: fixed; inset: 0; z-index: 20; background: rgba(0,0,0,0.35); opacity: 0; pointer-events: none; transition: opacity 0.2s ease; }
    .scrim.open { opacity: 1; pointer-events: auto; }
    .side-head { padding-left: 16px; }
    .sect { padding: 16px; }
  }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<div class="app">
  <div class="main">
    <header class="bar"><div class="col">
      <div class="title"><h1 id="title">MnM</h1><p id="status">No runs yet</p></div>
      <button class="btn only-narrow" id="panelBtn" type="button" aria-controls="side">Runs</button>
    </div></header>

    <main class="feed" id="feed" aria-live="polite"><div class="col" id="feedCol"></div></main>

    <div class="compose"><div class="col">
      <div class="menu" id="menu" role="listbox"></div>
      <form id="form">
        <textarea id="input" rows="1" placeholder="Message the team" autocomplete="off" aria-label="Message"></textarea>
        <button class="send" id="send" type="submit" aria-label="Send" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m5 12l7-7l7 7m-7 7V5"/></svg>
        </button>
      </form>
      <p class="hint">Enter to send · Shift+Enter for a new line · @ to mention a role</p>
    </div></div>
  </div>

  <div class="scrim" id="scrim"></div>
  <aside class="side" id="side" aria-label="Runs and team">
    <div class="side-head">
      <button class="icon-btn" id="backBtn" type="button" aria-label="Back to overview" hidden>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m12 19l-7-7l7-7m7 7H5"/></svg>
      </button>
      <h2 id="sideTitle">Overview</h2>
      <button class="icon-btn only-narrow" id="closeBtn" type="button" aria-label="Close">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="side-body" id="sideBody"></div>
  </aside>
</div>

<script>
const PEOPLE = ["builder", "scout", "reviewer", "questioner"];
const TEAM = ["builder", "scout", "reviewer", "questioner", "watchdog"];
const ROLE_RE = /(^|\s)@(builder|scout|reviewer|questioner)\b/gi;
const state = { data: null, sig: "", menuIdx: 0, menuItems: [], view: { kind: "overview" } };
const $ = (id) => document.getElementById(id);
const narrow = () => matchMedia("(max-width: 959px)").matches;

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
function words(s) { return String(s || "").toLowerCase().replace(/_/g, " "); }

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
function logo(p) {
  if (p.id === "watchdog") return `<span class="logo watch" title="ledger.py, no model">${WATCH_SVG}</span>`;
  if (p.id === "user") return `<span class="logo">${USER_SVG}</span>`;
  if (p.key) return `<span class="logo" title="${esc(LOGOS[p.key].name)}">${LOGOS[p.key].svg}</span>`;
  return `<span class="logo badge" aria-hidden="true">${esc((p.provider || p.name || "?").trim().charAt(0).toUpperCase())}</span>`;
}
function modelLabel(p) { return p.id === "watchdog" ? "ledger.py" : p.id === "user" ? "" : p.model; }
/* The signature line: logo · Role · model · time. Used in the feed, the side panel and the @ menu. */
function sigLine(p, time, asButton = true) {
  const model = modelLabel(p);
  const name = asButton && p.id !== "user" ? `<button class="role" data-agent="${esc(p.id)}" type="button">${esc(p.name)}</button>` : `<span class="role">${esc(p.name)}</span>`;
  return `<div class="sig">${logo(p)}${name}${model ? `<span class="model mono">${esc(model)}</span>` : ""}${time ? `<time class="mono">${esc(time)}</time>` : ""}</div>`;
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
function plain(text, n) { return String(text || "").replace(/```[\s\S]*?```/g, "[code]").replace(/^\s*[-•]\s+/gm, "").replace(/[`*$]/g, "").replace(/\s+/g, " ").trim().slice(0, n); }

/* ---------- Ledger helpers ---------- */
function rows() { return state.data?.ledger?.rows || []; }
function runRow(id) { return rows().find(r => r.exp_id === id); }
function decisionClass(d) {
  d = String(d || "");
  return d === "KEEP" || d === "BASELINE" ? "keep" : /REVERT|CRASH|BLOCKED/.test(d) ? "revert" : "open";
}
function alarmsOf(r) { return r && r.alarms && r.alarms !== "OK" ? r.alarms.split(/;\s*/).filter(Boolean) : []; }

/* ---------- Header ---------- */
function renderHeader(d) {
  $("title").textContent = d.title || "MnM";
  document.title = (d.title ? d.title + " · " : "") + "MnM — Make No Mistake";
  const L = d.ledger, n = L ? L.rows.length : 0;
  const best = L && L.best ? `best ${L.metric} ${fmtNum(L.best.metric_val)} · ` : "";
  $("status").textContent = n ? `${best}${n} run${n === 1 ? "" : "s"}` : "No runs yet";
}

/* ---------- Feed ---------- */
function groupsOf(msgs) {
  const groups = [];
  for (const m of msgs) {
    const last = groups[groups.length - 1];
    if (last && last.who === m.who && m.who !== "system" && !m.reply_to) last.items.push(m);
    else groups.push({ who: m.who, items: [m] });
  }
  return groups;
}
function runChip(id) {
  const r = runRow(id);
  const on = state.view.kind === "run" && state.view.id === id ? " on" : "";
  return `<button class="chip mono${on}" data-exp="${esc(id)}" type="button" title="${r ? esc(words(r.decision)) : "not logged yet"}"><i class="dot ${r ? decisionClass(r.decision) : ""}"></i>${esc(id)}${r ? `<span class="v">${fmtNum(r.metric_val)}</span>` : ""}</button>`;
}
function renderFeed(d, stick) {
  const feed = $("feed"), col = $("feedCol");
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
  const msgs = (d.messages || []).filter(m => m.text);
  if (!msgs.length && !(d.typing || []).length) {
    col.innerHTML = `<div class="empty">No messages yet. The team posts here as it works, and you can write to them below.</div>`;
    return;
  }
  const byId = Object.fromEntries(msgs.map(m => [m.id, m]));
  const html = [];
  for (const g of groupsOf(msgs)) {
    if (g.who === "system") { g.items.forEach(m => html.push(`<div class="divider">${esc(m.text)}</div>`)); continue; }
    const head = g.items[0];
    const p = member(g.who, head);
    const q = head.reply_to && byId[head.reply_to] ? `<div class="quote">${esc(member(byId[head.reply_to].who).name)}: ${esc(plain(byId[head.reply_to].text, 100))}</div>` : "";
    const exps = [...new Set(g.items.map(m => m.exp_id).filter(Boolean))];
    const ev = [...g.items].reverse().find(m => m.evidence || m.artifact);
    const refs = exps.map(runChip);
    if (ev) {
      const on = state.view.kind === "evidence" && state.view.msg === ev.id ? " on" : "";
      refs.push(`<button class="link-btn${on}" data-msg="${esc(ev.id)}" type="button">Evidence</button>`);
    }
    const cls = g.who === "user" ? " me" : g.who === "watchdog" ? " watch" : "";
    const ids = g.items.map(m => m.id).join(" ");
    html.push(`<article class="msg${cls}" data-ids="${esc(ids)}">${sigLine(p, head.time)}${q}<div class="body">${g.items.map(m => render(m.text)).join("")}</div>${refs.length ? `<div class="refs">${refs.join("")}</div>` : ""}</article>`);
  }
  for (const who of d.typing || []) {
    const p = member(who);
    html.push(`<article class="msg">${sigLine(p, "")}<div class="typing" aria-label="${esc(p.name)} is working"><i></i><i></i><i></i></div></article>`);
  }
  const top = feed.scrollTop;
  col.innerHTML = html.join("");
  feed.scrollTop = stick || nearBottom ? feed.scrollHeight : top;
}
function markSelected() {
  const v = state.view;
  document.querySelectorAll("#feedCol .chip").forEach(c => c.classList.toggle("on", v.kind === "run" && c.dataset.exp === v.id));
  document.querySelectorAll("#feedCol .link-btn[data-msg]").forEach(b => b.classList.toggle("on", v.kind === "evidence" && b.dataset.msg === v.msg));
}
function jumpTo(msgId) {
  const el = [...document.querySelectorAll("#feedCol .msg[data-ids]")].find(a => a.dataset.ids.split(" ").includes(msgId));
  if (!el) return;
  if (narrow()) closePanel();
  el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1400);
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-agent],[data-exp],[data-msg],[data-jump]");
  if (!t || t.closest(".menu")) return;
  if (t.dataset.jump) return jumpTo(t.dataset.jump);
  if (t.dataset.agent) return show({ kind: "agent", id: t.dataset.agent });
  if (t.dataset.exp && !t.dataset.msg) return show({ kind: "run", id: t.dataset.exp });
  if (t.dataset.msg) return show({ kind: "evidence", msg: t.dataset.msg });
});

/* ---------- Side panel ---------- */
function show(view) {
  state.view = view;
  renderSide();
  markSelected();
  if (narrow()) openPanel();
  $("sideBody").scrollTop = 0;
}
let lastFocus = null;
function openPanel() {
  if ($("side").classList.contains("open")) return;
  lastFocus = document.activeElement;
  $("side").classList.add("open");
  $("scrim").classList.add("open");
  $("closeBtn").focus();
}
function closePanel() {
  if (!$("side").classList.contains("open")) return;
  $("side").classList.remove("open");
  $("scrim").classList.remove("open");
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}
$("panelBtn").onclick = () => { state.view = { kind: "overview" }; renderSide(); openPanel(); };
$("closeBtn").onclick = closePanel;
$("scrim").onclick = closePanel;
$("backBtn").onclick = () => show({ kind: "overview" });

function renderSide() {
  const v = state.view;
  const out = v.kind === "run" ? runView(v.id) : v.kind === "agent" ? agentView(v.id) : v.kind === "evidence" ? evidenceView(v.msg) : overview();
  $("sideTitle").innerHTML = out.title;
  $("sideBody").innerHTML = out.body;
  $("backBtn").hidden = v.kind === "overview";
}

function overview() {
  const L = state.data?.ledger;
  const parts = [];
  if (L && L.best) {
    parts.push(`<section class="sect"><h3>Best ${esc(L.metric)}</h3><div class="big">${fmtNum(L.best.metric_val)}</div><div class="sub"><button class="link-btn mono" data-exp="${esc(L.best.exp_id)}" type="button" style="padding:0;height:auto">${esc(L.best.exp_id)}</button> · ${L.goal === "min" ? "lower" : "higher"} is better · ${esc(L.best.hypothesis || "")}</div></section>`);
  }
  const all = [...rows()].reverse();
  parts.push(`<section class="sect"><h3>Runs${all.length ? ` · ${all.length}` : ""}</h3>${all.length ? `<ul class="rows">${all.map(r => `<li><button type="button" data-exp="${esc(r.exp_id)}">
      <span class="row-top"><i class="dot ${decisionClass(r.decision)}"></i><span class="id mono">${esc(r.exp_id)}</span>${L?.best?.exp_id === r.exp_id ? `<span class="tag best">best</span>` : `<span class="tag">${esc(words(r.decision))}</span>`}${alarmsOf(r).length ? `<span class="tag" style="color:var(--warn)">${alarmsOf(r).length} alarm${alarmsOf(r).length > 1 ? "s" : ""}</span>` : ""}<span class="right mono">${fmtNum(r.metric_val)}</span></span>
      <span class="row-sub">${esc(r.hypothesis || "")}</span></button></li>`).join("")}</ul>` : `<p class="lead quiet">No runs yet. They appear here when the Builder logs them with <code class="mono">ledger.py log</code>.</p>`}</section>`);
  parts.push(`<section class="sect"><h3>Team</h3><ul class="rows team">${TEAM.map(id => {
    const p = member(id);
    const sub = id === "watchdog" ? "Alarms on every run · 0 tokens" : `${p.status}${p.tokens ? ` · ${fmtTokens(p.tokens)} tokens` : ""}${p.task && p.status !== "idle" ? ` · ${p.task}` : ""}`;
    return `<li><button type="button" data-agent="${id}"><span class="row-top">${logo(p)}<span class="id">${esc(p.name)}</span><span class="right mono quiet">${esc(modelLabel(p) || "—")}</span></span><span class="row-sub">${esc(sub)}</span></button></li>`;
  }).join("")}</ul></section>`);
  const t = document.documentElement.dataset.theme;
  parts.push(`<section class="sect prefs"><span>Theme</span><span class="seg"><button type="button" data-theme-set="light" class="${t === "light" ? "on" : ""}">Light</button><button type="button" data-theme-set="dark" class="${t === "dark" ? "on" : ""}">Dark</button></span></section>`);
  return { title: "Overview", body: parts.join("") };
}

function threadFor(list) {
  if (!list.length) return `<p class="lead quiet">No messages yet.</p>`;
  return `<div class="thread">${list.map(m => `<button type="button" data-jump="${esc(m.id)}">${sigLine(member(m.who, m), m.time, false)}<span class="excerpt">${esc(plain(m.text, 220))}</span></button>`).join("")}</div>`;
}

function runView(id) {
  const r = runRow(id);
  const L = state.data?.ledger || {};
  const msgs = (state.data?.messages || []).filter(m => m.exp_id === id && m.text);
  const parts = [];
  if (!r) {
    parts.push(`<section class="sect"><p class="lead"><span class="mono">${esc(id)}</span> isn't in the ledger yet. It appears once the run is logged.</p></section>`);
  } else {
    const gap = r.train_val ? Math.abs(Number(r.metric_val) - Number(r.train_val)).toFixed(4) : null;
    parts.push(`<section class="sect"><p class="lead">${esc(r.hypothesis || "No hypothesis recorded.")}</p></section>`);
    parts.push(`<section class="sect"><h3>Result</h3><dl class="facts">
      <dt>${esc(L.metric || "metric")}</dt><dd class="num">${fmtNum(r.metric_val)}${r.metric_std ? " ± " + fmtNum(r.metric_std) : ""}</dd>
      <dt>Decision</dt><dd><span class="dot ${decisionClass(r.decision)}" style="display:inline-block;margin-right:8px"></span>${esc(words(r.decision) || "—")}</dd>
      ${r.delta_vs_best ? `<dt>vs best</dt><dd class="num">${Number(r.delta_vs_best) >= 0 ? "+" : ""}${fmtNum(r.delta_vs_best)}</dd>` : ""}
      ${r.train_val ? `<dt>Train</dt><dd class="num">${fmtNum(r.train_val)} (gap ${gap})</dd>` : ""}
      ${r.secondary ? `<dt>Also</dt><dd class="num">${esc(r.secondary)}</dd>` : ""}
      ${r.p_value ? `<dt>p-value</dt><dd class="num">${fmtNum(r.p_value)}</dd>` : ""}
      <dt>Scale</dt><dd>${esc(r.scale || "full")}, ${esc(r.n_seeds || 1)} seed${r.n_seeds == 1 || !r.n_seeds ? "" : "s"}${r.kind && r.kind !== "optimize" ? `, ${esc(r.kind)}` : ""}</dd>
      <dt>Wall time</dt><dd class="num">${Number(r.wall_s || 0).toFixed(1)} s</dd>
      <dt>Leak audit</dt><dd>${r.leak_checked === "yes" ? "passed" : "not run"}</dd>
      ${r.git_sha ? `<dt>Commit</dt><dd class="num">${esc(r.git_sha)}</dd>` : ""}
    </dl></section>`);
    const al = alarmsOf(r);
    if (al.length) parts.push(`<section class="sect"><h3>Alarms</h3><ul class="alarms">${al.map(a => `<li>${esc(a)}</li>`).join("")}</ul></section>`);
  }
  parts.push(`<section class="sect"><h3>Discussion</h3>${threadFor(msgs)}</section>`);
  return { title: `<span class="mono">${esc(id)}</span>`, body: parts.join("") };
}

function agentView(id) {
  const p = member(id);
  const msgs = (state.data?.messages || []).filter(m => m.who === id && m.text).slice(-4).reverse();
  const watch = id === "watchdog";
  const parts = [`<section class="sect">${sigLine(p, "", false)}<p class="lead" style="margin-top:8px">${esc(p.role)}</p>
    ${watch ? "" : `<div class="actions"><button class="btn primary" id="mentionBtn" type="button">Message ${esc(p.name)}</button></div>`}</section>`];
  parts.push(`<section class="sect"><h3>Details</h3><dl class="facts">${watch
    ? `<dt>Source</dt><dd>Alarms from <code class="mono">ledger.py</code></dd><dt>Cost</dt><dd>No model, 0 tokens</dd>`
    : `<dt>Provider</dt><dd>${esc(p.providerName || "—")}</dd>
       <dt>Model</dt><dd class="num">${esc(p.model || "—")}</dd>
       <dt>Status</dt><dd>${esc(p.status)}</dd>
       <dt>Tokens</dt><dd class="num">${fmtTokens(p.tokens)}</dd>
       <dt>Working on</dt><dd>${esc(p.task || "—")}</dd>`}</dl></section>`);
  parts.push(`<section class="sect"><h3>Recent messages</h3>${threadFor(msgs)}</section>`);
  setTimeout(() => { const b = $("mentionBtn"); if (b) b.onclick = () => { if (narrow()) closePanel(); setInput(`@${id} `); }; });
  return { title: esc(p.name), body: parts.join("") };
}

function evidenceView(msgId) {
  const msgs = state.data?.messages || [];
  const m = msgs.find(x => x.id === msgId);
  if (!m) return { title: "Evidence", body: `<section class="sect"><p class="lead quiet">This message is no longer in the log.</p></section>` };
  const parts = [`<section class="sect">${sigLine(member(m.who, m), m.time, false)}<div class="body">${render(m.text)}</div>
    <div class="actions"><button class="btn" type="button" data-jump="${esc(m.id)}">Show in chat</button></div></section>`];
  if (m.evidence) parts.push(`<section class="sect"><h3>Evidence</h3><p class="lead">${esc(m.evidence)}</p></section>`);
  if (m.artifact) parts.push(`<section class="sect"><h3>File</h3><p class="lead mono">${esc(m.artifact)}</p></section>`);
  const meta = [m.git_sha && `<dt>Commit</dt><dd class="num">${esc(m.git_sha)}</dd>`, m.session_id && `<dt>Session</dt><dd class="num">${esc(m.session_id)}</dd>`, m.provenance && `<dt>Source</dt><dd>${esc(words(m.provenance))}</dd>`].filter(Boolean);
  if (meta.length) parts.push(`<section class="sect"><h3>Provenance</h3><dl class="facts">${meta.join("")}</dl></section>`);
  if (m.exp_id) {
    const r = runRow(m.exp_id);
    parts.push(`<section class="sect"><h3>Run</h3><ul class="rows"><li><button type="button" data-exp="${esc(m.exp_id)}"><span class="row-top"><i class="dot ${r ? decisionClass(r.decision) : ""}"></i><span class="id mono">${esc(m.exp_id)}</span><span class="tag">${r ? esc(words(r.decision)) : "not logged yet"}</span><span class="right mono">${r ? fmtNum(r.metric_val) : ""}</span></span>${r ? `<span class="row-sub">${esc(r.hypothesis || "")}</span>` : ""}</button></li></ul></section>`);
  }
  return { title: "Evidence", body: parts.join("") };
}

$("sideBody").addEventListener("click", (e) => {
  const b = e.target.closest("[data-theme-set]");
  if (b) { setTheme(b.dataset.themeSet, true); renderSide(); }
});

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
function fit() { input.style.height = "40px"; input.style.height = Math.min(Math.max(input.scrollHeight + 2, 40), 160) + "px"; }
function setInput(v) { input.value = v; fit(); send.disabled = !v.trim(); input.focus(); input.setSelectionRange(v.length, v.length); }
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

window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  menu.classList.remove("open");
  if (narrow() && $("side").classList.contains("open")) return closePanel();
  if (state.view.kind !== "overview") show({ kind: "overview" });
});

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
    const keep = $("sideBody").scrollTop;
    renderSide();
    $("sideBody").scrollTop = keep;
  } catch (e) {}
}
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
