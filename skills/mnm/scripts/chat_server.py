#!/usr/bin/env python3
"""MnM (Make No Mistake) localhost native iOS Messages server (zero external dependencies).

Authentic iOS Messages group chat UI for Zuck, Albert Einstein, Gordon Ramsay,
Socrates, Karen, and You (The Manager), with an iOS sheet for the live ML
Experiments Ledger + trend sparkline.
"""

import argparse
import csv
import json
import mimetypes
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

SKILL_DIR = Path(__file__).resolve().parent.parent
ASSETS_DIR = SKILL_DIR / "assets"
AVATARS_DIR = ASSETS_DIR / "avatars"

MEMBERS = {
    "zuck": {
        "id": "zuck",
        "name": "Zuck",
        "side": "right",
        "accent": "#1084FE",
        "initials": "MZ",
        "avatar": "/avatars/zuck.jpg",
        "bot": {"shape": "pebble", "color": "#1084FE", "expression": "round"},
    },
    "einstein": {
        "id": "einstein",
        "name": "Albert Einstein",
        "side": "left",
        "accent": "#00C972",
        "initials": "AE",
        "avatar": "/avatars/einstein.jpg",
        "bot": {"shape": "cloud", "color": "#00C972", "expression": "normal"},
    },
    "gordon-ramsay": {
        "id": "gordon-ramsay",
        "name": "Gordon Ramsay",
        "side": "left",
        "accent": "#FF263C",
        "initials": "GR",
        "avatar": "/avatars/gordon-ramsay.jpg",
        "bot": {"shape": "triangle", "color": "#FF263C", "expression": "focused"},
    },
    "socrates": {
        "id": "socrates",
        "name": "Socrates",
        "side": "left",
        "accent": "#9159FE",
        "initials": "SO",
        "avatar": "/avatars/socrates.jpg",
        "bot": {"shape": "diamond", "color": "#9159FE", "expression": "normal"},
    },
    "karen": {
        "id": "karen",
        "name": "Karen",
        "side": "left",
        "accent": "#FF9800",
        "initials": "KR",
        "avatar": "/avatars/karen.jpg",
        "bot": {"shape": "drop", "color": "#FF9800", "expression": "squint"},
    },
    "user": {
        "id": "user",
        "name": "You",
        "side": "right",
        "accent": "#34C759",
        "initials": "YOU",
        "avatar": "",
        "bot": {"shape": "circle", "color": "#34C759", "expression": "happy"},
    },
}

HTML_PAGE = r"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>MnM — Make No Mistake</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" crossorigin="anonymous" />
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js" crossorigin="anonymous"></script>
<script src="/assets/grokbot.js"></script>
<style>
  :root {
    --page-bg: #08080a;
    --phone-bg: #000000;
    --header-bg: rgba(24, 24, 26, 0.82);
    --sheet-bg: #1c1c1e;
    --surface: #1c1c1e;
    --surface-2: #2c2c2e;
    --bubble-left: #262629;
    --bubble-left-text: #ffffff;
    --bubble-right: #0a84ff;
    --bubble-right-text: #ffffff;
    --bubble-user: #30d158;
    --text: #ffffff;
    --muted: #8e8e93;
    --link: #0a84ff;
    --border: rgba(255, 255, 255, 0.11);
    --input-border: rgba(255, 255, 255, 0.22);
    --code-bg: rgba(255, 255, 255, 0.12);
    --tapback-bg: #3a3a3c;
    --tapback-me: #0a84ff;
    --phone-ring: rgba(255, 255, 255, 0.12);
  }
  [data-theme="light"] {
    --page-bg: #eceef2;
    --phone-bg: #ffffff;
    --header-bg: rgba(246, 246, 248, 0.86);
    --sheet-bg: #f2f2f7;
    --surface: #f2f2f7;
    --surface-2: #e5e5ea;
    --bubble-left: #e9e9eb;
    --bubble-left-text: #000000;
    --bubble-right: #007aff;
    --bubble-right-text: #ffffff;
    --bubble-user: #34c759;
    --text: #000000;
    --muted: #8e8e93;
    --link: #007aff;
    --border: rgba(0, 0, 0, 0.08);
    --input-border: rgba(0, 0, 0, 0.18);
    --code-bg: rgba(0, 0, 0, 0.07);
    --tapback-bg: #e5e5ea;
    --tapback-me: #007aff;
    --phone-ring: rgba(0, 0, 0, 0.08);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    background: var(--page-bg);
    color: var(--text);
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .stage {
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .phone {
    width: 100%;
    max-width: 430px;
    height: 100vh;
    max-height: 932px;
    background: var(--phone-bg);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
  }
  @media (min-width: 480px) {
    .stage { padding: 12px; }
    .phone {
      height: calc(100vh - 24px);
      border-radius: 48px;
      box-shadow: 0 30px 90px rgba(0,0,0,0.6), 0 0 0 1px var(--phone-ring);
    }
  }

  /* Native iOS Status Bar */
  .status-bar {
    height: 44px;
    padding: 12px 26px 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.02em;
    background: var(--header-bg);
    backdrop-filter: blur(28px) saturate(180%);
    -webkit-backdrop-filter: blur(28px) saturate(180%);
    position: relative;
    flex-shrink: 0;
    z-index: 6;
  }
  .island {
    position: absolute;
    left: 50%; top: 10px;
    transform: translateX(-50%);
    width: 108px; height: 28px;
    background: #000000;
    border-radius: 20px;
  }
  .status-icons {
    display: flex; align-items: center; gap: 6px;
    color: var(--text);
  }

  /* Clean iOS Messages Navigation Bar (zero fake buttons) */
  .header {
    background: var(--header-bg);
    backdrop-filter: blur(28px) saturate(180%);
    -webkit-backdrop-filter: blur(28px) saturate(180%);
    border-bottom: 0.5px solid var(--border);
    padding: 4px 14px 10px;
    display: flex;
    justify-content: center;
    align-items: center;
    flex-shrink: 0;
    z-index: 5;
  }
  .hdr-center {
    display: flex; flex-direction: column; align-items: center;
    cursor: pointer; min-width: 0;
  }
  .avatar-stack {
    display: flex; align-items: center; justify-content: center;
    gap: 2px;
    margin-bottom: 4px;
  }
  .stack-bot {
    width: 38px; height: 38px;
    display: flex; align-items: center; justify-content: center;
    background: transparent;
    cursor: pointer;
    transition: transform 0.14s ease, opacity 0.14s ease;
  }
  .stack-bot:hover { transform: scale(1.12); z-index: 3; }
  .stack-bot.dim { opacity: 0.28; }
  .stack-av {
    width: 36px; height: 36px;
    border-radius: 50%;
    object-fit: cover;
    border: 2px solid var(--phone-bg);
    margin-left: -10px;
    background: transparent;
    transition: transform 0.14s ease, opacity 0.14s ease;
  }
  .stack-av:first-child { margin-left: 0; }
  .stack-av:hover { transform: scale(1.08); z-index: 3; }
  .stack-av.dim { opacity: 0.32; }
  .group-title-row {
    display: flex; align-items: center; gap: 3px;
    font-size: 12px; font-weight: 500; color: var(--text);
    max-width: 100%;
  }
  .group-title {
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .group-chev { color: var(--muted); font-size: 12px; }

  /* Messages Feed */
  .feed {
    flex: 1;
    overflow-y: auto;
    padding: 8px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    scroll-behavior: smooth;
  }
  .feed::-webkit-scrollbar { width: 0; }

  .time-block {
    text-align: center;
    margin: 8px 0 10px;
    line-height: 1.35;
  }
  .time-kind { font-size: 11px; color: var(--muted); font-weight: 500; }
  .time-stamp { font-size: 11px; color: var(--muted); font-weight: 600; }

  .sys-note {
    text-align: center;
    font-size: 11.5px;
    color: var(--muted);
    margin: 10px 24px;
  }

  .row {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }
  .row.cluster-start { margin-top: 11px; }
  .row.right { justify-content: flex-end; }

  .av-slot { width: 34px; flex-shrink: 0; display: flex; justify-content: center; align-items: flex-end; margin-bottom: 1px; background: transparent; }
  .bot-host {
    width: 34px; height: 34px;
    display: flex; align-items: center; justify-content: center;
    background: transparent;
    cursor: pointer;
  }
  .msg-av {
    width: 30px; height: 30px; border-radius: 50%;
    object-fit: cover; background: transparent;
    animation: dot-bob 4.2s ease-in-out infinite;
    transition: transform 0.16s ease;
  }
  .msg-av:hover { transform: scale(1.14); }
  @keyframes dot-bob {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-1.5px) scale(1.03); }
  }
  .row.typing-row .msg-av { animation: dot-talk 1.1s ease-in-out infinite; }
  @keyframes dot-talk {
    0%, 100% { transform: translateY(0) rotate(0deg) scale(1); }
    35% { transform: translateY(-2.5px) rotate(-4deg) scale(1.06); }
    70% { transform: translateY(-1px) rotate(4deg) scale(1.04); }
  }
  .col {
    display: flex; flex-direction: column;
    max-width: 75%;
    position: relative;
  }
  .row.right .col { align-items: flex-end; }

  .sender-name {
    font-size: 11.5px;
    font-weight: 400;
    color: var(--muted);
    margin: 0 0 3px 13px;
  }

  .reply-quote {
    font-size: 12px;
    color: var(--muted);
    background: var(--surface);
    padding: 6px 11px;
    border-radius: 14px;
    margin-bottom: -4px;
    padding-bottom: 10px;
    opacity: 0.85;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bubble-wrap { position: relative; max-width: 100%; }
  .bubble {
    padding: 8px 13px;
    border-radius: 19px;
    font-size: 15.5px;
    line-height: 1.32;
    letter-spacing: -0.01em;
    word-wrap: break-word;
    background: var(--bubble-left);
    color: var(--bubble-left-text);
    position: relative;
    cursor: pointer;
    z-index: 1;
  }
  .row.right .bubble {
    background: var(--bubble-right);
    color: var(--bubble-right-text);
  }
  .row.right.user-msg .bubble {
    background: var(--bubble-user);
    color: #fff;
  }

  /* Genuine iOS Curved Speech Bubble Tails */
  .row.left.tail .bubble::before {
    content: "";
    position: absolute;
    z-index: -1;
    bottom: 0; left: -7px;
    height: 18px; width: 18px;
    background: var(--bubble-left);
    border-bottom-right-radius: 15px;
  }
  .row.left.tail .bubble::after {
    content: "";
    position: absolute;
    z-index: 0;
    bottom: 0; left: -10px;
    width: 10px; height: 19px;
    background: var(--phone-bg);
    border-bottom-right-radius: 10px;
  }
  .row.right.tail .bubble::before {
    content: "";
    position: absolute;
    z-index: -1;
    bottom: 0; right: -7px;
    height: 18px; width: 18px;
    background: var(--bubble-right);
    border-bottom-left-radius: 15px;
  }
  .row.right.user-msg.tail .bubble::before { background: var(--bubble-user); }
  .row.right.tail .bubble::after {
    content: "";
    position: absolute;
    z-index: 0;
    bottom: 0; right: -10px;
    width: 10px; height: 19px;
    background: var(--phone-bg);
    border-bottom-left-radius: 10px;
  }

  .bubble p { margin: 0 0 6px; }
  .bubble p:last-child { margin-bottom: 0; }
  .bubble ul { margin: 4px 0 4px 16px; padding: 0; }
  .bubble li { margin: 2px 0; }
  .bubble code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    background: var(--code-bg);
    padding: 1px 5px;
    border-radius: 5px;
  }
  .bubble pre {
    margin: 6px 0;
    padding: 8px 10px;
    border-radius: 12px;
    background: rgba(0, 0, 0, 0.42);
    border: 0.5px solid rgba(255, 255, 255, 0.12);
    overflow-x: auto;
    scrollbar-width: none;
  }
  [data-theme="light"] .bubble pre {
    background: rgba(0, 0, 0, 0.06);
    border-color: rgba(0, 0, 0, 0.09);
  }
  .bubble pre::-webkit-scrollbar { display: none; }
  .bubble pre code {
    background: none;
    padding: 0;
    font-size: 12px;
    line-height: 1.45;
    white-space: pre;
    display: block;
  }
  .math-inline {
    font-family: "Cambria Math", "STIX Two Math", Georgia, "Times New Roman", serif;
    font-style: italic;
    font-size: 15px;
    background: var(--code-bg);
    padding: 0 4px;
    border-radius: 5px;
  }
  .math-block {
    font-family: "Cambria Math", "STIX Two Math", Georgia, "Times New Roman", serif;
    font-style: italic;
    font-size: 15px;
    text-align: center;
    background: rgba(0, 0, 0, 0.30);
    border: 0.5px solid rgba(255, 255, 255, 0.10);
    border-radius: 12px;
    padding: 7px 10px;
    margin: 6px 0;
    overflow-x: auto;
  }
  [data-theme="light"] .math-block {
    background: rgba(0, 0, 0, 0.05);
    border-color: rgba(0, 0, 0, 0.08);
  }
  .row.right .bubble code,
  .row.right .bubble .math-inline { background: rgba(0,0,0,0.20); }
  .row.right .bubble pre,
  .row.right .bubble .math-block { background: rgba(0,0,0,0.24); border-color: rgba(255,255,255,0.18); }

  /* Authentic iOS Tapback Badges */
  .tapbacks {
    display: flex; gap: 2px;
    position: absolute;
    top: -13px; right: -8px;
    z-index: 4;
  }
  .row.right .tapbacks { right: auto; left: -8px; }
  .tapback {
    background: var(--tapback-bg);
    border: 2px solid var(--phone-bg);
    border-radius: 14px;
    min-width: 26px; height: 24px;
    padding: 0 6px;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 13px;
  }
  .tapback.mine { background: var(--tapback-me); }

  .react-bar {
    display: none; gap: 4px; margin-top: 5px;
    background: var(--surface-2);
    border-radius: 999px;
    padding: 4px 8px;
    width: fit-content;
    box-shadow: 0 8px 24px rgba(0,0,0,0.35);
  }
  .col.show-react .react-bar { display: flex; }
  .react-opt {
    background: none; border: none; cursor: pointer; font-size: 16px; padding: 1px 3px;
  }

  .receipt {
    font-size: 11px; font-weight: 500;
    color: var(--muted);
    margin: 4px 6px 0;
  }

  /* Authentic iOS 3-dot Typing Bubble */
  .typing-bubble {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 12px 15px;
    background: var(--bubble-left);
    border-radius: 19px;
    position: relative;
  }
  .typing-dot {
    width: 7px; height: 7px; border-radius: 50%;
    background: var(--muted);
    animation: bounce 1.2s infinite ease-in-out;
  }
  .typing-dot:nth-child(2) { animation-delay: 0.18s; }
  .typing-dot:nth-child(3) { animation-delay: 0.36s; }
  @keyframes bounce {
    0%, 60%, 100% { transform: translateY(0); opacity: 0.4; }
    30% { transform: translateY(-4px); opacity: 1; }
  }

  /* Native iOS Messages Input Bar */
  .composer {
    padding: 6px 14px 6px;
    background: var(--phone-bg);
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .input-pill {
    flex: 1;
    display: flex; align-items: center;
    border: 1px solid var(--input-border);
    border-radius: 20px;
    padding: 4px 5px 4px 13px;
    background: var(--phone-bg);
  }
  .input-pill input {
    flex: 1; border: none; background: transparent;
    color: var(--text); font-size: 16px; outline: none;
    padding: 3px 6px 3px 0;
  }
  .input-pill input::placeholder { color: var(--muted); }
  .send-btn {
    width: 28px; height: 28px; border-radius: 50%;
    border: none; background: var(--link); color: #fff;
    font-size: 16px; font-weight: 700; cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .home-indicator {
    height: 20px; background: var(--phone-bg);
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .home-bar { width: 134px; height: 5px; border-radius: 99px; background: var(--text); opacity: 0.85; }

  /* Native iOS Modal Sheet for Group Info + ML Ledger */
  .sheet-backdrop {
    position: absolute; inset: 0;
    background: rgba(0,0,0,0.52);
    display: none; align-items: flex-end;
    z-index: 20;
  }
  .sheet-backdrop.open { display: flex; }
  .sheet {
    width: 100%; max-height: 80%;
    background: var(--sheet-bg);
    border-top-left-radius: 24px; border-top-right-radius: 24px;
    padding: 10px 18px 26px;
    overflow-y: auto;
    scrollbar-width: none;
  }
  .sheet::-webkit-scrollbar { display: none; }
  .sheet-grab {
    width: 38px; height: 5px; border-radius: 99px;
    background: var(--muted); opacity: 0.4;
    margin: 0 auto 12px;
  }
  .sheet-hdr {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 12px;
  }
  .sheet-title { font-size: 17px; font-weight: 700; }
  .sheet-done {
    background: none; border: none; color: var(--link);
    font-size: 16px; font-weight: 600; cursor: pointer;
  }
  .spark-wrap {
    background: var(--phone-bg);
    border-radius: 14px;
    padding: 10px 12px 6px;
    margin-bottom: 10px;
  }
  .spark-meta {
    display: flex; justify-content: space-between;
    font-size: 11px; color: var(--muted);
    margin-bottom: 4px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .ledger-card {
    background: var(--phone-bg);
    border-radius: 14px;
    padding: 2px 14px;
  }
  .ledger-row {
    padding: 10px 0;
    border-bottom: 0.5px solid var(--border);
  }
  .ledger-row:last-child { border-bottom: none; }
  .ledger-top {
    display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
    font-size: 13.5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .ledger-hyp { color: var(--muted); font-size: 12.5px; margin-top: 3px; }
  .dec-KEEP { color: #30d158; font-weight: 700; }
  .dec-BASELINE { color: #64d2ff; font-weight: 700; }
  .dec-REVERT, .dec-NOISE_REVERT, .dec-CRASH { color: #ff453a; font-weight: 700; }
</style>
</head>
<body>
<div class="stage">
  <div class="phone">
    <div class="status-bar">
      <span id="clock">9:41</span>
      <div class="island"></div>
      <div class="status-icons" aria-hidden="true">
        <svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor">
          <rect x="0" y="7" width="3" height="4" rx="0.8"/>
          <rect x="4.5" y="5" width="3" height="6" rx="0.8"/>
          <rect x="9" y="2.5" width="3" height="8.5" rx="0.8"/>
          <rect x="13.5" y="0" width="3" height="11" rx="0.8"/>
        </svg>
        <svg width="15" height="11" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M1.5 4.2C5.2 0.9 10.8 0.9 14.5 4.2"/>
          <path d="M4.1 7C6.3 5 9.7 5 11.9 7"/>
          <circle cx="8" cy="10" r="1.2" fill="currentColor" stroke="none"/>
        </svg>
        <svg width="25" height="12" viewBox="0 0 25 12" fill="none">
          <rect x="0.7" y="1" width="21" height="10" rx="2.6" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.1"/>
          <rect x="2.2" y="2.5" width="18" height="7" rx="1.4" fill="currentColor"/>
          <path d="M23 4.2V7.8C23.9 7.5 24.3 6.8 24.3 6C24.3 5.2 23.9 4.5 23 4.2Z" fill="currentColor" fill-opacity="0.45"/>
        </svg>
      </div>
    </div>

    <div class="header">
      <div class="hdr-center" id="hdrCenter" title="Tap for ML Ledger & Theme">
        <div class="avatar-stack" id="avatarStack"></div>
        <div class="group-title-row">
          <span class="group-title" id="groupTitle">MnM</span>
          <span class="group-chev">›</span>
        </div>
      </div>
    </div>

    <div class="feed" id="feed"></div>

    <form class="composer" id="composer">
      <div class="input-pill">
        <input id="msgInput" type="text" placeholder="iMessage" autocomplete="off" />
        <button class="send-btn" type="submit" aria-label="Send">↑</button>
      </div>
    </form>
    <div class="home-indicator"><div class="home-bar"></div></div>

    <div class="sheet-backdrop" id="sheetBackdrop">
      <div class="sheet" onclick="event.stopPropagation()">
        <div class="sheet-grab"></div>
        <div class="sheet-hdr">
          <span class="sheet-title" id="sheetTitle">Experiments Ledger</span>
          <div style="display:flex;gap:14px;align-items:center;">
            <button class="sheet-done" id="avatarModeBtn" type="button" style="font-weight:500;">3D Dots</button>
            <button class="sheet-done" id="themeBtn" type="button" style="font-weight:500;">Light Mode</button>
            <button class="sheet-done" id="sheetClose" type="button">Done</button>
          </div>
        </div>
        <div id="sparkSlot"></div>
        <div class="ledger-card" id="ledgerBody">No experiments logged yet.</div>
      </div>
    </div>
  </div>
</div>

<script>
const state = { data: null, filter: null, lastSig: "", activeReactId: null, avatarMode: "grokbot", headerBots: [], feedBots: [] };

function destroyBots(list) {
  while (list.length) {
    try { list.pop().destroy(); } catch (e) {}
  }
}

function mountBot(el, member, size, botState = "idle") {
  if (!window.GrokBot || !el) return null;
  const cfg = (member && member.bot) || { shape: "circle", color: "#1084FE", expression: "normal" };
  const bot = new window.GrokBot(el, {
    shape: cfg.shape,
    color: cfg.color,
    size,
    state: botState,
    followPointer: true,
    autonomous: true,
    extent: 1.15,
  });
  if (cfg.expression && botState === "idle") {
    bot.setExpression(cfg.expression, true);
  }
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    if (member && member.id === "gordon-ramsay") bot.shake();
    else bot.bounce(1.2);
    bot.blink(true);
  });
  return bot;
}

function updateClock() {
  const d = new Date();
  document.getElementById("clock").textContent =
    d.getHours().toString().padStart(2, "0") + ":" + d.getMinutes().toString().padStart(2, "0");
}
updateClock();
setInterval(updateClock, 15000);

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cleanQuote(s) {
  return String(s || "").replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
}

function replaceBalancedCmd(s, cmd, fn) {
  let out = s, guard = 0;
  while (out.includes(cmd) && guard++ < 20) {
    const start = out.indexOf(cmd);
    let pos = start + cmd.length;
    const args = [];
    while (pos < out.length && out[pos] === "{") {
      let depth = 0, i = pos;
      for (; i < out.length; i++) {
        if (out[i] === "{") depth++;
        else if (out[i] === "}") { depth--; if (depth === 0) break; }
      }
      if (depth !== 0) break;
      args.push(out.slice(pos + 1, i));
      pos = i + 1;
    }
    if (!args.length) break;
    out = out.slice(0, start) + fn(args) + out.slice(pos);
  }
  return out;
}

function renderMath(raw, displayMode) {
  const expr = String(raw || "").trim();
  if (window.katex) {
    try {
      return window.katex.renderToString(expr, { displayMode, throwOnError: false });
    } catch (e) {}
  }
  let s = expr;
  s = replaceBalancedCmd(s, "\\text", ([a]) => a);
  s = replaceBalancedCmd(s, "\\mathrm", ([a]) => a);
  s = replaceBalancedCmd(s, "\\sqrt", ([a]) => `√(${a})`);
  s = replaceBalancedCmd(s, "\\frac", (args) => args.length >= 2 ? `(${args[0]}) / (${args[1]})` : args[0]);
  s = esc(s);
  const sym = [
    [/\\tanh(?![A-Za-z])/g, "tanh"], [/\\log(?![A-Za-z])/g, "log"], [/\\exp(?![A-Za-z])/g, "exp"],
    [/\\sum(?![A-Za-z])/g, "∑"], [/\\prod(?![A-Za-z])/g, "∏"], [/\\cdot(?![A-Za-z])/g, "·"], [/\\times(?![A-Za-z])/g, "×"],
    [/\\pm(?![A-Za-z])/g, "±"], [/\\approx(?![A-Za-z])/g, "≈"], [/\\neq(?![A-Za-z])/g, "≠"],
    [/\\le(?![A-Za-z])/g, "≤"], [/\\ge(?![A-Za-z])/g, "≥"], [/\\to(?![A-Za-z])/g, "→"], [/\\infty(?![A-Za-z])/g, "∞"],
    [/\\Phi(?![A-Za-z])/g, "Φ"], [/\\phi(?![A-Za-z])/g, "φ"], [/\\sigma(?![A-Za-z])/g, "σ"],
    [/\\tau(?![A-Za-z])/g, "τ"], [/\\lambda(?![A-Za-z])/g, "λ"], [/\\alpha(?![A-Za-z])/g, "α"], [/\\beta(?![A-Za-z])/g, "β"],
    [/\*/g, "·"],
  ];
  for (const [re, rep] of sym) s = s.replace(re, rep);
  s = s.replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>")
       .replace(/\^([A-Za-z0-9]+)/g, "<sup>$1</sup>")
       .replace(/_\{([^}]+)\}/g, "<sub>$1</sub>")
       .replace(/_([A-Za-z0-9]+)/g, "<sub>$1</sub>");
  return s;
}

function renderInline(line) {
  const slots = [];
  const stash = (html) => { const idx = slots.length; slots.push(html); return `\u0000S${idx}\u0000`; };
  let s = String(line || "");
  s = s.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${esc(c)}</code>`));
  s = s.replace(/\$([^$\n]+)\$/g, (_, m) => stash(`<span class="math-inline">${renderMath(m, false)}</span>`));
  s = esc(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000S(\d+)\u0000/g, (_, i) => slots[Number(i)]);
}

function renderText(text) {
  const src = String(text || "");
  const tokenRe = /(```[a-zA-Z0-9_-]*\n[\s\S]*?```|\$\$[\s\S]*?\$\$)/g;
  const parts = src.split(tokenRe);
  let out = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("```") && part.endsWith("```")) {
      const body = part.replace(/^```[a-zA-Z0-9_-]*\n?/, "").replace(/```$/, "").replace(/\n$/, "");
      out.push(`<pre><code>${esc(body)}</code></pre>`);
    } else if (part.startsWith("$$") && part.endsWith("$$")) {
      out.push(`<div class="math-block">${renderMath(part.slice(2, -2), true)}</div>`);
    } else {
      const lines = part.split("\n");
      let inList = false;
      for (const raw of lines) {
        const t = raw.trim();
        if (!t) {
          if (inList) { out.push("</ul>"); inList = false; }
          continue;
        }
        if (/^[-•]\s+/.test(t)) {
          if (!inList) { out.push("<ul>"); inList = true; }
          out.push(`<li>${renderInline(t.replace(/^[-•]\s+/, ""))}</li>`);
        } else {
          if (inList) { out.push("</ul>"); inList = false; }
          out.push(`<p>${renderInline(raw)}</p>`);
        }
      }
      if (inList) out.push("</ul>");
    }
  }
  return out.join("") || "<p></p>";
}

function renderHeader(data) {
  document.getElementById("groupTitle").textContent = data.title || "MnM";
  const order = ["einstein", "gordon-ramsay", "socrates", "karen", "zuck"];
  const stack = document.getElementById("avatarStack");
  destroyBots(state.headerBots);
  stack.innerHTML = "";
  for (const id of order) {
    const m = data.members[id];
    if (!m) continue;
    if (state.avatarMode === "grokbot" && window.GrokBot) {
      const slot = document.createElement("div");
      slot.className = "stack-bot" + (state.filter && state.filter !== id ? " dim" : "");
      slot.title = `${m.name} — tap to filter`;
      const isTyping = (data.typing || []).includes(id);
      const bot = mountBot(slot, m, 36, isTyping ? "working" : "idle");
      if (bot) state.headerBots.push(bot);
      slot.onclick = (e) => {
        e.stopPropagation();
        if (bot) bot.bounce(1.2);
        state.filter = (state.filter === id) ? null : id;
        renderAll(state.data, true);
      };
      stack.appendChild(slot);
    } else {
      const img = document.createElement("img");
      img.className = "stack-av" + (state.filter && state.filter !== id ? " dim" : "");
      img.src = m.avatar;
      img.alt = m.name;
      img.title = `${m.name} — tap to filter`;
      img.onclick = (e) => {
        e.stopPropagation();
        state.filter = (state.filter === id) ? null : id;
        renderAll(state.data, true);
      };
      stack.appendChild(img);
    }
  }
}

function renderSparkline(ledger) {
  const kept = (ledger.rows || []).filter(r => r.decision === "KEEP" || r.decision === "BASELINE");
  if (kept.length < 2) return "";
  const vals = kept.map(r => Number(r.metric_val));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = (hi - lo) || 1e-6;
  const W = 340, H = 56, pad = 6;
  const pts = vals.map((v, i) => {
    const x = pad + (i / (vals.length - 1)) * (W - 2 * pad);
    const y = pad + (1 - (v - lo) / span) * (H - 2 * pad);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const poly = pts.map(p => p.join(",")).join(" ");
  const dots = pts.map((p, i) =>
    `<circle cx="${p[0]}" cy="${p[1]}" r="${i === pts.length - 1 ? 3.5 : 2.3}" fill="${i === pts.length - 1 ? "#30d158" : "#0a84ff"}"/>`
  ).join("");
  return `<div class="spark-wrap">
    <div class="spark-meta"><span>${esc(ledger.metric)} (${esc(ledger.goal)})</span><span>${lo.toFixed(4)} – ${hi.toFixed(4)}</span></div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="56" style="display:block">
      <polyline fill="none" stroke="#0a84ff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${poly}"/>
      ${dots}
    </svg>
  </div>`;
}

function renderLedger(ledger) {
  const body = document.getElementById("ledgerBody");
  const spark = document.getElementById("sparkSlot");
  if (!ledger || !ledger.rows || !ledger.rows.length) {
    spark.innerHTML = "";
    body.innerHTML = `<div class="ledger-row" style="color:var(--muted)">No experiments logged yet.</div>`;
    return;
  }
  const best = ledger.best;
  document.getElementById("sheetTitle").textContent = best
    ? `Best ${ledger.metric}: ${Number(best.metric_val).toFixed(4)}`
    : `${ledger.metric} (${ledger.goal})`;
  spark.innerHTML = renderSparkline(ledger);
  let html = "";
  for (const r of ledger.rows.slice(-14).reverse()) {
    const std = r.metric_std ? ` ±${Number(r.metric_std).toFixed(4)}` : "";
    const tr = r.train_val ? ` · tr ${Number(r.train_val).toFixed(4)}` : "";
    const sec = r.secondary ? ` · ${esc(r.secondary)}` : "";
    const pv = r.p_value ? ` · p=${Number(r.p_value).toFixed(3)}` : "";
    const alarm = r.karen_alarm || "OK";
    html += `<div class="ledger-row">
      <div class="ledger-top">
        <span><strong>${esc(r.exp_id)}</strong> (${esc(r.scale || "full")})</span>
        <span class="dec-${esc(r.decision)}">${Number(r.metric_val).toFixed(4)}${std} · ${esc(r.decision)}</span>
      </div>
      <div class="ledger-hyp">${esc(r.hypothesis)} (${Number(r.wall_s).toFixed(2)}s${tr}${sec}${pv}${alarm !== "OK" ? " · " + esc(alarm) : ""})</div>
    </div>`;
  }
  body.innerHTML = html;
}

function renderFeed(data, forceScroll) {
  const feed = document.getElementById("feed");
  const nearBottom = (feed.scrollHeight - feed.scrollTop - feed.clientHeight) < 90;
  const msgs = (data.messages || []).filter(m => !state.filter || m.who === state.filter || m.who === "system");
  const msgById = Object.fromEntries((data.messages || []).map(m => [m.id, m]));

  let html = "";
  if (msgs.length) {
    const t0 = msgs.find(m => m.time)?.time || "";
    html += `<div class="time-block"><div class="time-kind">iMessage</div><div class="time-stamp">Today ${esc(t0)}</div></div>`;
  }
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.who === "system") {
      html += `<div class="sys-note">${esc(m.text)}</div>`;
      continue;
    }
    const prev = i > 0 ? msgs[i - 1] : null;
    const next = i < msgs.length - 1 ? msgs[i + 1] : null;
    const clusterStart = !prev || prev.who !== m.who;
    const clusterEnd = !next || next.who !== m.who;
    const member = data.members[m.who] || { name: m.who, side: "left", avatar: "/avatars/zuck.jpg" };
    const isRight = member.side === "right";

    const rowCls = [
      "row",
      isRight ? "right" : "left",
      m.who === "user" ? "user-msg" : "",
      clusterStart ? "cluster-start" : "",
      clusterEnd ? "tail" : "",
    ].join(" ");

    const replyObj = m.reply_to ? msgById[m.reply_to] : null;
    const replyHtml = replyObj
      ? `<div class="reply-quote">${esc(cleanQuote(replyObj.text).slice(0, 56))}</div>`
      : "";

    const reacts = m.reactions || [];
    const tapHtml = reacts.length
      ? `<div class="tapbacks">${reacts.map(r => `<span class="tapback${r.who === "user" ? " mine" : ""}" title="${esc(r.who)}">${esc(r.emoji)}</span>`).join("")}</div>`
      : "";

    const nameHtml = (!isRight && clusterStart)
      ? `<div class="sender-name">${esc(member.name)}</div>`
      : "";

    const avHtml = !isRight
      ? `<div class="av-slot">${
          clusterEnd
            ? (state.avatarMode === "grokbot" && window.GrokBot
                ? `<div class="bot-host" data-bot-who="${esc(m.who)}" data-bot-state="idle"></div>`
                : `<img class="msg-av" src="${member.avatar}" alt="${esc(member.name)}" />`)
            : ""
        }</div>`
      : "";

    const showReactCls = state.activeReactId === m.id ? " show-react" : "";
    const receiptHtml = (isRight && i === msgs.length - 1)
      ? `<div class="receipt">Delivered</div>`
      : "";

    html += `<div class="${rowCls}">
      ${avHtml}
      <div class="col${showReactCls}" data-msgid="${esc(m.id)}">
        ${nameHtml}
        ${replyHtml}
        <div class="bubble-wrap">
          ${tapHtml}
          <div class="bubble" onclick="toggleReact('${esc(m.id)}')">${renderText(m.text)}</div>
        </div>
        <div class="react-bar">
          ${["❤️","👍","👎","😂","‼️","💀"].map(e => `<button type="button" class="react-opt" onclick="sendReact('${esc(m.id)}','${e}')">${e}</button>`).join("")}
        </div>
        ${receiptHtml}
      </div>
    </div>`;
  }

  for (const who of (data.typing || [])) {
    const member = data.members[who];
    if (!member) continue;
    const typAv = (state.avatarMode === "grokbot" && window.GrokBot)
      ? `<div class="bot-host" data-bot-who="${esc(who)}" data-bot-state="working"></div>`
      : `<img class="msg-av" src="${member.avatar}" alt="${esc(member.name)}" />`;
    html += `<div class="row left cluster-start tail typing-row">
      <div class="av-slot">${typAv}</div>
      <div class="col">
        <div class="sender-name">${esc(member.name)}</div>
        <div class="typing-bubble"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>
      </div>
    </div>`;
  }

  destroyBots(state.feedBots);
  feed.innerHTML = html;
  if (state.avatarMode === "grokbot" && window.GrokBot) {
    feed.querySelectorAll(".bot-host").forEach((el) => {
      const who = el.getAttribute("data-bot-who");
      const bState = el.getAttribute("data-bot-state") || "idle";
      const member = data.members[who];
      const bot = mountBot(el, member, 34, bState);
      if (bot) state.feedBots.push(bot);
    });
  }
  if (nearBottom || forceScroll) feed.scrollTop = feed.scrollHeight;
}

function renderAll(data, forceScroll = false) {
  if (!data) return;
  renderHeader(data);
  renderLedger(data.ledger);
  renderFeed(data, forceScroll);
}

window.toggleReact = (id) => {
  state.activeReactId = (state.activeReactId === id) ? null : id;
  renderFeed(state.data, false);
};

window.sendReact = async (id, emoji) => {
  state.activeReactId = null;
  await fetch("/api/react", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, who: "user", emoji }),
  });
  poll(true);
};

async function poll(force = false) {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const sig = JSON.stringify([data.title, data.messages, data.typing, data.ledger]);
    if (force || sig !== state.lastSig) {
      const firstLoad = !state.lastSig;
      state.lastSig = sig;
      state.data = data;
      renderAll(data, firstLoad);
    }
  } catch (e) {}
}

const backdrop = document.getElementById("sheetBackdrop");
document.getElementById("hdrCenter").onclick = () => backdrop.classList.add("open");
document.getElementById("sheetClose").onclick = () => backdrop.classList.remove("open");
backdrop.onclick = () => backdrop.classList.remove("open");

document.getElementById("themeBtn").onclick = () => {
  const root = document.documentElement;
  const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
  root.setAttribute("data-theme", next);
  document.getElementById("themeBtn").textContent = next === "dark" ? "Light Mode" : "Dark Mode";
};

document.getElementById("avatarModeBtn").onclick = () => {
  state.avatarMode = state.avatarMode === "grokbot" ? "dots" : "grokbot";
  document.getElementById("avatarModeBtn").textContent = state.avatarMode === "grokbot" ? "3D Dots" : "Grok Bots";
  renderAll(state.data, false);
};

document.getElementById("composer").onsubmit = async (e) => {
  e.preventDefault();
  const inp = document.getElementById("msgInput");
  const text = inp.value.trim();
  if (!text) return;
  inp.value = "";
  await fetch("/api/user-message", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  poll(true);
};

window.addEventListener("load", () => { if (state.data) renderAll(state.data, false); });
poll(true);
setInterval(() => poll(false), 600);
</script>
</body>
</html>
"""


def fallback_svg(member_id: str) -> bytes:
    m = MEMBERS.get(member_id, {"initials": "MN", "accent": "#0A84FF"})
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <rect width="128" height="128" rx="64" fill="{m['accent']}"/>
      <text x="64" y="76" text-anchor="middle" fill="#fff" font-family="-apple-system,Arial,sans-serif" font-size="44" font-weight="800">{m['initials']}</text>
    </svg>"""
    return svg.encode("utf-8")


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

    react_file = state_dir / "reactions.jsonl"
    if react_file.exists():
        by_id = {m.get("id"): m for m in msgs}
        for line in react_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                r = json.loads(line)
                target = by_id.get(r.get("id"))
                if target is not None:
                    target.setdefault("reactions", []).append(
                        {"who": r.get("who", ""), "emoji": r.get("emoji", "")}
                    )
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
        rows = []
        try:
            with open(lp, "r", encoding="utf-8", newline="") as f:
                rows = list(csv.DictReader(f, delimiter="\t"))
        except Exception:
            pass
        kept = [r for r in rows if r.get("decision") in ("KEEP", "BASELINE")]
        best = None
        if kept:
            goal = lmeta.get("goal", "min")
            best = (
                min(kept, key=lambda r: float(r["metric_val"]))
                if goal == "min"
                else max(kept, key=lambda r: float(r["metric_val"]))
            )
        ledger = {
            "metric": lmeta.get("metric", "metric"),
            "goal": lmeta.get("goal", "min"),
            "rows": rows,
            "best": best,
        }

    return {
        "title": meta.get("title", "MnM"),
        "members": MEMBERS,
        "messages": msgs,
        "typing": typing,
        "ledger": ledger,
    }


def make_handler(state_dir: Path, ledger_path: Optional[Path], server_ref: list):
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

        def do_GET(self):
            parsed = urlparse(self.path)
            if parsed.path in ("/", "/index.html"):
                self._send(200, HTML_PAGE.encode("utf-8"), "text/html; charset=utf-8")
                return
            if parsed.path == "/api/state":
                payload = json.dumps(read_state(state_dir, ledger_path)).encode("utf-8")
                self._send(200, payload, "application/json; charset=utf-8")
                return
            if parsed.path == "/assets/grokbot.js":
                js_path = ASSETS_DIR / "grokbot.js"
                if js_path.exists():
                    self._send(200, js_path.read_bytes(), "application/javascript; charset=utf-8")
                else:
                    self._send(404, b"Not found", "text/plain")
                return
            if parsed.path.startswith("/avatars/"):
                fname = os.path.basename(parsed.path)
                stem = Path(fname).stem
                fpath = AVATARS_DIR / fname
                if not fpath.exists():
                    for ext in (".svg", ".jpg", ".jpeg", ".png", ".webp"):
                        cand = AVATARS_DIR / (stem + ext)
                        if cand.exists():
                            fpath = cand
                            break
                if fpath.exists() and fpath.is_file():
                    ctype = "image/svg+xml" if fpath.suffix.lower() == ".svg" else (mimetypes.guess_type(str(fpath))[0] or "image/jpeg")
                    self._send(200, fpath.read_bytes(), ctype)
                else:
                    self._send(200, fallback_svg(stem), "image/svg+xml")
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
                text = str(data.get("text", "")).strip()
                if text:
                    msg = {
                        "id": f"u_{int(time.time()*1000)}",
                        "who": "user",
                        "text": text,
                        "time": time.strftime("%H:%M", time.localtime()),
                    }
                    with open(state_dir / "messages.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(msg) + "\n")
                    with open(state_dir / "user_inbox.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(msg) + "\n")
                self._send(200, b'{"ok":true}', "application/json")
                return

            if parsed.path == "/api/react":
                rec = {
                    "id": str(data.get("id", "")),
                    "who": str(data.get("who", "user")),
                    "emoji": str(data.get("emoji", "🔥")),
                }
                if rec["id"]:
                    with open(state_dir / "reactions.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(rec) + "\n")
                self._send(200, b'{"ok":true}', "application/json")
                return

            if parsed.path == "/api/shutdown":
                self._send(200, b'{"ok":true}', "application/json")
                threading.Thread(target=server_ref[0].shutdown, daemon=True).start()
                return

            self._send(404, b"Not found", "text/plain")

    return Handler


def main():
    p = argparse.ArgumentParser(description="MnM localhost iOS Messages server")
    p.add_argument("--dir", default=".mnm", help="State directory")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--bind", default="127.0.0.1", help="Host interface to bind")
    p.add_argument("--ledger", default=None, help="Optional path to experiments.tsv")
    args = p.parse_args()

    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    ledger_path = Path(args.ledger).resolve() if args.ledger else None

    server_ref = []
    port = args.port
    httpd = None
    for candidate in range(port, port + 40):
        try:
            httpd = ThreadingHTTPServer((args.bind, candidate), make_handler(state_dir, ledger_path, server_ref))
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
