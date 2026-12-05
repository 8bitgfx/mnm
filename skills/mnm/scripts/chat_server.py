#!/usr/bin/env python3
"""MnM (Make No Mistake) localhost native iOS 18 Messages PM & Research Console.

Zero external dependencies. Features:
- Transparent spring-animated 3D plush Dot avatars (zero box/circle background)
- Tap any avatar to inspect live model, provider, token usage, and current task
- Tap any technical claim / experiment pill to inspect supporting metrics & evidence
- Interactive @mention autocomplete in composer + threaded replies + quick PM directives
- Frosted-glass iOS 18 Tapback overlay, zero-flicker incremental DOM, and live Ledger sheet
"""

import argparse
import csv
import json
import mimetypes
import os
import re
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
        "role": "Coordinator · Coder & PM",
        "side": "right",
        "accent": "#0A84FF",
        "initials": "MZ",
        "avatar": "/avatars/zuck.png",
        "default_model": "Primary Flagship",
        "default_provider": "Parent session",
        "default_task": "Coordinating experiments & logging ledger",
    },
    "einstein": {
        "id": "einstein",
        "name": "Albert Einstein",
        "role": "Researcher · Papers & Fast Libs",
        "side": "left",
        "accent": "#30D158",
        "initials": "AE",
        "avatar": "/avatars/einstein.png",
        "default_model": "Fast Mid-Tier",
        "default_provider": "Scout tier",
        "default_task": "Scouting papers, Rust/C++ crates & math",
    },
    "gordon-ramsay": {
        "id": "gordon-ramsay",
        "name": "Gordon Ramsay",
        "role": "Murphy's Law · Falsifier",
        "side": "left",
        "accent": "#FF453A",
        "initials": "GR",
        "avatar": "/avatars/gordon-ramsay.png",
        "default_model": "Cross-Family Verifier",
        "default_provider": "High-precision tier",
        "default_task": "Auditing splits, leakage, math & baselines",
    },
    "socrates": {
        "id": "socrates",
        "name": "Socrates",
        "role": "Pure Socratic Gadfly",
        "side": "left",
        "accent": "#BF5AF2",
        "initials": "SO",
        "avatar": "/avatars/socrates.png",
        "default_model": "Cross-Family Flagship",
        "default_provider": "Deep reasoning tier",
        "default_task": "Questioning assumptions & fairness",
    },
    "karen": {
        "id": "karen",
        "name": "Karen",
        "role": "ROI Cop · 0ms Watchdog",
        "side": "left",
        "accent": "#FF9F0A",
        "initials": "KR",
        "avatar": "/avatars/karen.png",
        "default_model": "0-Token Script + Mini",
        "default_provider": "ledger.py + fast triage",
        "default_task": "Guarding budget, stalls & overfit gaps",
    },
    "user": {
        "id": "user",
        "name": "You",
        "role": "The Manager",
        "side": "right",
        "accent": "#34C759",
        "initials": "YOU",
        "avatar": "",
        "default_model": "Human",
        "default_provider": "Manager",
        "default_task": "Directing the council",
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
<style>
  :root {
    --page-bg: #050507;
    --phone-bg: #000000;
    --header-bg: rgba(18, 18, 21, 0.74);
    --composer-bg: rgba(0, 0, 0, 0.80);
    --sheet-bg: #1c1c1e;
    --card-bg: #2c2c2e;
    --card-inner: #141416;
    --bubble-left: #262629;
    --bubble-left-text: #ffffff;
    --bubble-right: #0a84ff;
    --bubble-right-text: #ffffff;
    --bubble-user: #30d158;
    --text: #ffffff;
    --muted: #8e8e93;
    --link: #0a84ff;
    --border: rgba(255, 255, 255, 0.10);
    --input-border: rgba(255, 255, 255, 0.18);
    --input-bg: rgba(28, 28, 30, 0.78);
    --code-bg: rgba(255, 255, 255, 0.12);
    --tapback-bg: #323236;
    --tapback-me: #0a84ff;
    --glass-bg: rgba(30, 30, 35, 0.94);
    --glass-border: rgba(255, 255, 255, 0.16);
    --phone-ring: rgba(255, 255, 255, 0.13);
    --dot-shadow: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.55));
    --spring: cubic-bezier(0.22, 1, 0.36, 1);
    --ios-sheet: cubic-bezier(0.32, 0.72, 0, 1);
  }
  [data-theme="light"] {
    --page-bg: #e8eaef;
    --phone-bg: #ffffff;
    --header-bg: rgba(247, 247, 249, 0.78);
    --composer-bg: rgba(255, 255, 255, 0.84);
    --sheet-bg: #f2f2f7;
    --card-bg: #ffffff;
    --card-inner: #e9e9ee;
    --bubble-left: #e9e9eb;
    --bubble-left-text: #000000;
    --bubble-right: #007aff;
    --bubble-right-text: #ffffff;
    --bubble-user: #34c759;
    --text: #000000;
    --muted: #8e8e93;
    --link: #007aff;
    --border: rgba(0, 0, 0, 0.08);
    --input-border: rgba(0, 0, 0, 0.15);
    --input-bg: rgba(255, 255, 255, 0.94);
    --code-bg: rgba(0, 0, 0, 0.07);
    --tapback-bg: #e5e5ea;
    --tapback-me: #007aff;
    --glass-bg: rgba(255, 255, 255, 0.94);
    --glass-border: rgba(0, 0, 0, 0.09);
    --phone-ring: rgba(0, 0, 0, 0.09);
    --dot-shadow: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.18));
  }

  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    margin: 0; padding: 0; height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    background: var(--page-bg);
    color: var(--text);
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    transition: background 0.3s ease, color 0.3s ease;
  }

  .stage { height: 100vh; display: flex; align-items: center; justify-content: center; }
  .phone {
    width: 100%; max-width: 440px; height: 100vh; max-height: 940px;
    background: var(--phone-bg);
    display: flex; flex-direction: column; overflow: hidden; position: relative;
    transition: background 0.3s ease;
  }
  @media (min-width: 480px) {
    .stage { padding: 14px; }
    .phone {
      height: calc(100vh - 28px);
      border-radius: 50px;
      box-shadow: 0 36px 100px rgba(0,0,0,0.62), 0 0 0 1px var(--phone-ring);
    }
  }

  /* Translucent Floating iOS Header */
  .top-chrome {
    position: absolute; top: 0; left: 0; right: 0; z-index: 12;
    background: var(--header-bg);
    backdrop-filter: blur(32px) saturate(190%);
    -webkit-backdrop-filter: blur(32px) saturate(190%);
    border-bottom: 0.5px solid var(--border);
    transition: background 0.3s ease;
  }
  .status-bar {
    height: 44px; padding: 12px 28px 0;
    display: flex; align-items: center; justify-content: space-between;
    font-size: 15px; font-weight: 600; letter-spacing: -0.02em; position: relative;
  }
  .island {
    position: absolute; left: 50%; top: 10px; transform: translateX(-50%);
    width: 108px; height: 28px; background: #000; border-radius: 20px;
  }
  .status-icons { display: flex; align-items: center; gap: 6px; color: var(--text); }
  .header { padding: 2px 14px 9px; display: flex; flex-direction: column; align-items: center; }
  .hdr-center {
    display: flex; flex-direction: column; align-items: center;
    cursor: pointer; user-select: none; min-width: 0;
  }
  .avatar-stack {
    display: flex; align-items: flex-end; justify-content: center;
    height: 44px; margin-bottom: 2px;
  }
  .dot-btn {
    width: 40px; height: 40px; margin-left: -5px;
    padding: 0; border: none; background: transparent; cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    position: relative; transition: opacity 0.22s ease;
  }
  .dot-btn:first-child { margin-left: 0; }
  .dot-btn.dim { opacity: 0.28; }
  .dot-btn img {
    width: 40px; height: 40px; object-fit: contain; background: transparent;
    filter: var(--dot-shadow); will-change: transform; pointer-events: none;
  }
  .dot-status-pip {
    position: absolute; right: 2px; bottom: 1px;
    width: 9px; height: 9px; border-radius: 50%;
    border: 2px solid var(--phone-bg);
    background: #30d158;
    opacity: 0; transform: scale(0.5);
    transition: opacity 0.2s ease, transform 0.25s var(--spring);
  }
  .dot-btn.busy .dot-status-pip { opacity: 1; transform: scale(1); }

  .group-title-row {
    display: flex; align-items: center; gap: 3px;
    font-size: 12.5px; font-weight: 600; color: var(--text);
  }
  .group-chev { color: var(--muted); font-size: 13px; }
  .live-pill {
    margin-top: 2px;
    font-size: 11px; color: var(--muted);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    display: flex; align-items: center; gap: 6px;
  }
  .live-pill .best-tag { color: #30d158; font-weight: 600; }

  .filter-bar {
    display: flex; align-items: center; justify-content: center; gap: 8px;
    font-size: 11.5px; color: var(--muted);
    max-height: 0; opacity: 0; overflow: hidden;
    transition: max-height 0.26s var(--spring), opacity 0.2s ease, padding 0.26s var(--spring);
  }
  .filter-bar.active { max-height: 32px; opacity: 1; padding: 0 0 8px; }
  .filter-clear {
    background: var(--code-bg); border: none; color: var(--link);
    font-size: 11px; font-weight: 600; padding: 2px 9px; border-radius: 99px; cursor: pointer;
  }

  /* Smooth Native-Feel iOS Feed */
  .feed {
    flex: 1; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
    padding: 134px 14px 96px;
    display: flex; flex-direction: column; gap: 2px; scroll-behavior: smooth;
  }
  .feed::-webkit-scrollbar { width: 0; }

  .time-block { text-align: center; margin: 4px 0 12px; line-height: 1.35; }
  .time-kind { font-size: 11px; color: var(--muted); font-weight: 500; }
  .time-stamp { font-size: 11px; color: var(--muted); font-weight: 600; }
  .sys-note { text-align: center; font-size: 11.5px; color: var(--muted); margin: 10px 24px; }

  .row {
    display: flex; align-items: flex-end; gap: 8px;
    transition: opacity 0.22s ease, transform 0.28s var(--spring);
  }
  .row.enter { animation: msg-in 0.34s var(--spring) both; }
  @keyframes msg-in {
    from { opacity: 0; transform: translateY(10px) scale(0.96); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .row.cluster-start { margin-top: 12px; }
  .row.right { justify-content: flex-end; }
  .row.has-tapbacks { margin-top: 16px; }

  /* Floating transparent 3D plush Dot pfp — tap to inspect agent! */
  .av-slot {
    width: 34px; flex-shrink: 0;
    display: flex; justify-content: center; align-items: flex-end;
    margin-bottom: 1px; background: transparent;
  }
  .msg-dot {
    width: 34px; height: 34px; object-fit: contain; background: transparent;
    cursor: pointer; filter: var(--dot-shadow); will-change: transform; user-select: none;
  }

  .col { display: flex; flex-direction: column; max-width: 76%; position: relative; }
  .row.right .col { align-items: flex-end; }
  .sender-name {
    font-size: 11.5px; font-weight: 400; color: var(--muted);
    margin: 0 0 3px 13px; cursor: pointer; width: fit-content;
  }
  .sender-name:hover { color: var(--text); }

  .reply-quote {
    font-size: 12px; color: var(--muted);
    background: var(--card-inner);
    padding: 6px 11px 10px; border-radius: 14px; margin-bottom: -5px; opacity: 0.88;
    max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  .bubble-wrap { position: relative; max-width: 100%; }
  .bubble {
    padding: 8.5px 13.5px; border-radius: 19px;
    font-size: 15.5px; line-height: 1.35; letter-spacing: -0.012em;
    word-wrap: break-word; background: var(--bubble-left); color: var(--bubble-left-text);
    position: relative; cursor: pointer; z-index: 1;
    transition: transform 0.18s var(--spring), background 0.25s ease;
    user-select: text;
  }
  .bubble:active { transform: scale(0.98); }
  .row.right .bubble { background: var(--bubble-right); color: var(--bubble-right-text); }
  .row.right.user-msg .bubble { background: var(--bubble-user); color: #fff; }

  .row.left.tail .bubble::before {
    content: ""; position: absolute; z-index: -1; bottom: 0; left: -7px;
    height: 18px; width: 18px; background: var(--bubble-left); border-bottom-right-radius: 15px;
    transition: background 0.25s ease;
  }
  .row.left.tail .bubble::after {
    content: ""; position: absolute; z-index: 0; bottom: 0; left: -10px;
    width: 10px; height: 19px; background: var(--phone-bg); border-bottom-right-radius: 10px;
    transition: background 0.3s ease;
  }
  .row.right.tail .bubble::before {
    content: ""; position: absolute; z-index: -1; bottom: 0; right: -7px;
    height: 18px; width: 18px; background: var(--bubble-right); border-bottom-left-radius: 15px;
  }
  .row.right.user-msg.tail .bubble::before { background: var(--bubble-user); }
  .row.right.tail .bubble::after {
    content: ""; position: absolute; z-index: 0; bottom: 0; right: -10px;
    width: 10px; height: 19px; background: var(--phone-bg); border-bottom-left-radius: 10px;
    transition: background 0.3s ease;
  }

  .bubble p { margin: 0 0 6px; }
  .bubble p:last-child { margin-bottom: 0; }
  .bubble ul { margin: 4px 0 4px 16px; padding: 0; }
  .bubble li { margin: 2px 0; }
  .bubble code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px; background: var(--code-bg); padding: 1.5px 5.5px; border-radius: 6px;
    -webkit-box-decoration-break: clone; box-decoration-break: clone;
  }
  .bubble pre {
    margin: 7px 0; padding: 9px 11px; border-radius: 13px;
    background: rgba(0, 0, 0, 0.42); border: 0.5px solid rgba(255, 255, 255, 0.12);
    overflow-x: auto; scrollbar-width: none;
  }
  [data-theme="light"] .bubble pre { background: rgba(0,0,0,0.06); border-color: rgba(0,0,0,0.09); }
  .bubble pre::-webkit-scrollbar { display: none; }
  .bubble pre code { background: none; padding: 0; font-size: 12px; line-height: 1.45; white-space: pre; display: block; }
  .math-inline {
    font-family: "Cambria Math", "STIX Two Math", Georgia, serif;
    font-style: italic; font-size: 15px; background: var(--code-bg); padding: 0 4px; border-radius: 5px;
  }
  .math-block {
    font-family: "Cambria Math", "STIX Two Math", Georgia, serif;
    font-style: italic; font-size: 15px; text-align: center;
    background: rgba(0, 0, 0, 0.28); border: 0.5px solid rgba(255, 255, 255, 0.10);
    border-radius: 13px; padding: 8px 11px; margin: 7px 0; overflow-x: auto;
  }
  [data-theme="light"] .math-block { background: rgba(0,0,0,0.05); border-color: rgba(0,0,0,0.08); }
  .row.right .bubble code, .row.right .bubble .math-inline { background: rgba(0,0,0,0.22); }
  .row.right .bubble pre, .row.right .bubble .math-block { background: rgba(0,0,0,0.24); border-color: rgba(255,255,255,0.18); }

  /* @mention highlight + clickable technical claim / evidence chip */
  .mention-tag {
    font-weight: 600; color: #5ac8fa; cursor: pointer;
    border-radius: 5px; padding: 0 2px;
  }
  [data-theme="light"] .mention-tag { color: #0066d6; }
  .row.right .mention-tag { color: #ffffff; text-decoration: underline; text-underline-offset: 2px; }

  .claim-bar {
    display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px;
  }
  .claim-chip {
    display: inline-flex; align-items: center; gap: 5px;
    border: 0.5px solid var(--border);
    background: rgba(255, 255, 255, 0.08);
    color: inherit;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px; font-weight: 600;
    padding: 3px 9px; border-radius: 999px; cursor: pointer;
    transition: transform 0.16s var(--spring), background 0.16s ease;
  }
  [data-theme="light"] .claim-chip { background: rgba(0, 0, 0, 0.05); }
  .row.right .claim-chip { background: rgba(0, 0, 0, 0.22); border-color: rgba(255, 255, 255, 0.22); }
  .claim-chip:hover { transform: translateY(-1px); background: rgba(10, 132, 255, 0.24); }
  .claim-dot { width: 6.5px; height: 6.5px; border-radius: 50%; background: #30d158; flex-shrink: 0; }
  .claim-dot.warn { background: #ff9f0a; }
  .claim-dot.kill { background: #ff453a; }

  /* Authentic iOS Tapback Badges */
  .tapbacks {
    display: flex; gap: 3px; position: absolute; top: -14px; right: -8px;
    z-index: 4; pointer-events: none;
  }
  .row.right .tapbacks { right: auto; left: -8px; }
  .tapback {
    background: var(--tapback-bg); border: 2px solid var(--phone-bg);
    border-radius: 14px; min-width: 27px; height: 25px; padding: 0 6px;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 13px; box-shadow: 0 2px 8px rgba(0,0,0,0.28);
    animation: tap-pop 0.34s var(--spring) both;
  }
  .tapback.mine { background: var(--tapback-me); }
  @keyframes tap-pop {
    0% { opacity: 0; transform: scale(0.35) translateY(6px); }
    65% { opacity: 1; transform: scale(1.14) translateY(-1px); }
    100% { opacity: 1; transform: scale(1) translateY(0); }
  }
  .receipt { font-size: 11px; font-weight: 500; color: var(--muted); margin: 4px 6px 0; }

  /* Floating iOS 18 Tapback + Action Overlay (React, Reply, Inspect, Copy) */
  .tap-overlay {
    position: absolute; inset: 0; z-index: 25;
    background: rgba(0, 0, 0, 0.36);
    backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
    opacity: 0; pointer-events: none; transition: opacity 0.22s ease;
  }
  .tap-overlay.open { opacity: 1; pointer-events: auto; }
  .tap-stack {
    position: absolute; display: flex; flex-direction: column; gap: 8px;
    transform: scale(0.84) translateY(8px); opacity: 0;
    transition: transform 0.28s var(--spring), opacity 0.18s ease;
  }
  .tap-overlay.open .tap-stack { transform: scale(1) translateY(0); opacity: 1; }
  .tap-picker {
    display: flex; align-items: center; gap: 3px; padding: 5px 9px; border-radius: 999px;
    background: var(--glass-bg); backdrop-filter: blur(28px) saturate(180%);
    -webkit-backdrop-filter: blur(28px) saturate(180%);
    border: 0.5px solid var(--glass-border); box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
  }
  .tap-opt {
    width: 37px; height: 37px; border-radius: 50%; border: none; background: transparent;
    font-size: 20px; cursor: pointer; display: flex; align-items: center; justify-content: center;
    transition: transform 0.18s var(--spring), background 0.15s ease;
  }
  .tap-opt:hover { transform: scale(1.26) translateY(-3px); background: var(--code-bg); }
  .tap-actions {
    display: flex; gap: 6px; justify-content: center;
  }
  .tap-act-btn {
    border: 0.5px solid var(--glass-border);
    background: var(--glass-bg);
    backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
    color: var(--text); font-size: 12.5px; font-weight: 600;
    padding: 6px 12px; border-radius: 999px; cursor: pointer;
    box-shadow: 0 8px 24px rgba(0,0,0,0.3);
    transition: transform 0.16s var(--spring);
  }
  .tap-act-btn:active { transform: scale(0.94); }
  .row.spotlight { position: relative; z-index: 26; }
  .row.spotlight .bubble { transform: scale(1.02); box-shadow: 0 14px 36px rgba(0,0,0,0.42); }

  /* Authentic iOS 3-dot Typing Bubble */
  .typing-bubble {
    display: inline-flex; align-items: center; gap: 4.5px;
    padding: 12px 15px; background: var(--bubble-left); border-radius: 19px;
  }
  .typing-dot {
    width: 7.5px; height: 7.5px; border-radius: 50%; background: var(--muted);
    animation: bounce 1.25s infinite ease-in-out;
  }
  .typing-dot:nth-child(2) { animation-delay: 0.18s; }
  .typing-dot:nth-child(3) { animation-delay: 0.36s; }
  @keyframes bounce {
    0%, 60%, 100% { transform: translateY(0); opacity: 0.42; }
    30% { transform: translateY(-4px); opacity: 1; }
  }

  /* Floating Composer + Reply Banner + @mention Autocomplete */
  .bottom-chrome {
    position: absolute; bottom: 0; left: 0; right: 0; z-index: 15;
    background: var(--composer-bg);
    backdrop-filter: blur(28px) saturate(180%); -webkit-backdrop-filter: blur(28px) saturate(180%);
    padding-top: 6px;
  }
  .mention-menu {
    position: absolute; left: 14px; right: 14px; bottom: 100%; margin-bottom: 6px;
    background: var(--glass-bg);
    backdrop-filter: blur(28px) saturate(190%); -webkit-backdrop-filter: blur(28px) saturate(190%);
    border: 0.5px solid var(--glass-border);
    border-radius: 18px; padding: 6px;
    box-shadow: 0 14px 40px rgba(0,0,0,0.45);
    display: none; flex-direction: column; gap: 2px;
    animation: menu-up 0.22s var(--spring) both;
  }
  .mention-menu.open { display: flex; }
  @keyframes menu-up {
    from { opacity: 0; transform: translateY(8px) scale(0.97); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .mention-item {
    display: flex; align-items: center; gap: 10px;
    border: none; background: transparent; color: var(--text);
    padding: 7px 10px; border-radius: 12px; cursor: pointer; text-align: left;
    transition: background 0.12s ease;
  }
  .mention-item:hover, .mention-item.sel { background: rgba(10, 132, 255, 0.22); }
  .mention-item img { width: 28px; height: 28px; object-fit: contain; filter: var(--dot-shadow); }
  .mention-item .m-name { font-size: 13.5px; font-weight: 600; }
  .mention-item .m-sub { font-size: 11.5px; color: var(--muted); margin-left: auto; }

  .reply-banner {
    display: none; align-items: center; justify-content: space-between; gap: 8px;
    margin: 0 16px 6px; padding: 6px 11px;
    background: var(--card-bg); border-left: 3px solid var(--link);
    border-radius: 10px; font-size: 12px; color: var(--muted);
  }
  .reply-banner.open { display: flex; }
  .reply-banner strong { color: var(--text); }
  .reply-x {
    border: none; background: transparent; color: var(--muted); font-size: 16px; cursor: pointer;
    padding: 0 4px;
  }

  .composer { padding: 0 14px 4px; display: flex; align-items: center; gap: 8px; }
  .at-btn {
    width: 32px; height: 32px; border-radius: 50%; border: none;
    background: var(--code-bg); color: var(--muted);
    font-size: 15px; font-weight: 700; cursor: pointer; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center;
    transition: transform 0.16s var(--spring), color 0.15s ease;
  }
  .at-btn:hover { color: var(--text); transform: scale(1.06); }
  .input-pill {
    flex: 1; display: flex; align-items: center;
    border: 1px solid var(--input-border); border-radius: 22px;
    padding: 4px 5px 4px 14px; background: var(--input-bg);
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
  }
  .input-pill:focus-within { border-color: var(--link); box-shadow: 0 0 0 2px rgba(10, 132, 255, 0.18); }
  .input-pill input {
    flex: 1; border: none; background: transparent; color: var(--text);
    font-size: 15.5px; outline: none; padding: 4px 8px 4px 0;
  }
  .input-pill input::placeholder { color: var(--muted); }
  .send-btn {
    width: 30px; height: 30px; border-radius: 50%; border: none;
    background: var(--link); color: #fff; font-size: 16px; font-weight: 700;
    cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
    transition: transform 0.18s var(--spring), opacity 0.18s ease;
  }
  .send-btn:active { transform: scale(0.88); }
  .send-btn.empty { opacity: 0.35; }
  .home-indicator { height: 22px; display: flex; align-items: center; justify-content: center; }
  .home-bar { width: 134px; height: 5px; border-radius: 99px; background: var(--text); opacity: 0.85; }

  /* Spring-Animated Native iOS Sheets (Control Center / Agent Inspector / Evidence Drawer) */
  .sheet-backdrop {
    position: absolute; inset: 0;
    background: rgba(0, 0, 0, 0.48);
    backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
    display: flex; align-items: flex-end; z-index: 30;
    opacity: 0; pointer-events: none; transition: opacity 0.26s ease;
  }
  .sheet-backdrop.open { opacity: 1; pointer-events: auto; }
  .sheet {
    width: 100%; max-height: 84%;
    background: var(--sheet-bg);
    border-top-left-radius: 26px; border-top-right-radius: 26px;
    padding: 10px 18px 28px; overflow-y: auto; scrollbar-width: none;
    transform: translateY(100%); transition: transform 0.40s var(--ios-sheet);
    box-shadow: 0 -12px 48px rgba(0,0,0,0.45);
  }
  .sheet-backdrop.open .sheet { transform: translateY(0); }
  .sheet::-webkit-scrollbar { display: none; }
  .sheet-grab { width: 38px; height: 5px; border-radius: 99px; background: var(--muted); opacity: 0.42; margin: 0 auto 14px; }
  .sheet-hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
  .sheet-title { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; }
  .sheet-done { background: none; border: none; color: var(--link); font-size: 16px; font-weight: 600; cursor: pointer; }

  .seg-ctrl { display: flex; background: var(--card-inner); padding: 3px; border-radius: 10px; margin-bottom: 14px; }
  .seg-btn {
    flex: 1; border: none; background: transparent; color: var(--muted);
    font-size: 13px; font-weight: 600; padding: 6px 0; border-radius: 8px;
    cursor: pointer; transition: background 0.2s ease, color 0.2s ease;
  }
  .seg-btn.active { background: var(--card-bg); color: var(--text); box-shadow: 0 1px 4px rgba(0,0,0,0.18); }

  .tab-pane { display: none; }
  .tab-pane.active { display: block; }

  .card { background: var(--card-bg); border-radius: 16px; padding: 12px 14px; margin-bottom: 12px; }
  .kv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
  .kv { background: var(--card-inner); border-radius: 12px; padding: 9px 11px; }
  .kv-k { font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
  .kv-v { font-size: 13.5px; font-weight: 700; margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

  .agent-hero { display: flex; align-items: center; gap: 14px; }
  .agent-hero img { width: 68px; height: 68px; object-fit: contain; filter: var(--dot-shadow); cursor: pointer; }
  .agent-name { font-size: 19px; font-weight: 700; letter-spacing: -0.02em; }
  .agent-role { font-size: 13px; color: var(--muted); margin-top: 2px; }
  .status-pill {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
    padding: 3px 9px; border-radius: 99px; margin-top: 6px;
    background: rgba(48, 209, 88, 0.16); color: #30d158;
  }
  .status-pill.idle { background: var(--code-bg); color: var(--muted); }
  .tok-bar-bg { height: 7px; border-radius: 99px; background: var(--card-inner); overflow: hidden; margin-top: 8px; }
  .tok-bar-fill { height: 100%; border-radius: 99px; background: var(--link); transition: width 0.35s var(--spring); }

  .btn-row { display: flex; gap: 8px; margin-top: 12px; }
  .ios-btn {
    flex: 1; border: none; border-radius: 12px; padding: 10px 12px;
    font-size: 13.5px; font-weight: 600; cursor: pointer;
    background: var(--card-inner); color: var(--text);
    transition: transform 0.16s var(--spring), opacity 0.16s ease;
  }
  .ios-btn.primary { background: var(--link); color: #fff; }
  .ios-btn:active { transform: scale(0.97); }

  .team-row {
    display: flex; align-items: center; gap: 11px; padding: 10px 0;
    border-bottom: 0.5px solid var(--border); cursor: pointer;
  }
  .team-row:last-child { border-bottom: none; }
  .team-row img { width: 38px; height: 38px; object-fit: contain; filter: var(--dot-shadow); }
  .team-meta { flex: 1; min-width: 0; }
  .team-top { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
  .team-task { font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }

  .pm-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .spark-meta {
    display: flex; justify-content: space-between; font-size: 11px; color: var(--muted);
    margin-bottom: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .ledger-row { padding: 11px 0; border-bottom: 0.5px solid var(--border); cursor: pointer; }
  .ledger-row:last-child { border-bottom: none; }
  .ledger-top {
    display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
    font-size: 13px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .ledger-hyp { color: var(--muted); font-size: 12.5px; margin-top: 3px; line-height: 1.35; }
  .dec-KEEP { color: #30d158; font-weight: 700; }
  .dec-BASELINE { color: #64d2ff; font-weight: 700; }
  .dec-REVERT, .dec-NOISE_REVERT, .dec-CRASH { color: #ff453a; font-weight: 700; }
</style>
</head>
<body>
<div class="stage">
  <div class="phone" id="phone">
    <div class="top-chrome">
      <div class="status-bar">
        <span id="clock">9:41</span>
        <div class="island"></div>
        <div class="status-icons" aria-hidden="true">
          <svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor">
            <rect x="0" y="7" width="3" height="4" rx="0.8"/><rect x="4.5" y="5" width="3" height="6" rx="0.8"/>
            <rect x="9" y="2.5" width="3" height="8.5" rx="0.8"/><rect x="13.5" y="0" width="3" height="11" rx="0.8"/>
          </svg>
          <svg width="15" height="11" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
            <path d="M1.5 4.2C5.2 0.9 10.8 0.9 14.5 4.2"/><path d="M4.1 7C6.3 5 9.7 5 11.9 7"/><circle cx="8" cy="10" r="1.2" fill="currentColor" stroke="none"/>
          </svg>
          <svg width="25" height="12" viewBox="0 0 25 12" fill="none">
            <rect x="0.7" y="1" width="21" height="10" rx="2.6" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.1"/>
            <rect x="2.2" y="2.5" width="18" height="7" rx="1.4" fill="currentColor"/>
            <path d="M23 4.2V7.8C23.9 7.5 24.3 6.8 24.3 6C24.3 5.2 23.9 4.5 23 4.2Z" fill="currentColor" fill-opacity="0.45"/>
          </svg>
        </div>
      </div>

      <div class="header">
        <div class="hdr-center" id="hdrCenter" title="Tap for Ledger, Team & PM Controls">
          <div class="avatar-stack" id="avatarStack"></div>
          <div class="group-title-row">
            <span class="group-title" id="groupTitle">MnM</span>
            <span class="group-chev">›</span>
          </div>
          <div class="live-pill" id="livePill">5 Agents · Ready</div>
        </div>
      </div>
      <div class="filter-bar" id="filterBar">
        <span id="filterLabel"></span>
        <button class="filter-clear" id="filterClear" type="button">Show all</button>
      </div>
    </div>

    <div class="feed" id="feed"></div>

    <div class="bottom-chrome">
      <div class="mention-menu" id="mentionMenu"></div>
      <div class="reply-banner" id="replyBanner">
        <span id="replyText">Replying...</span>
        <button type="button" class="reply-x" id="replyCancel" aria-label="Cancel reply">×</button>
      </div>
      <form class="composer" id="composer">
        <button type="button" class="at-btn" id="atBtn" title="Mention an agent (@)">@</button>
        <div class="input-pill">
          <input id="msgInput" type="text" placeholder="iMessage · type @ to ping an agent" autocomplete="off" />
          <button class="send-btn empty" id="sendBtn" type="submit" aria-label="Send">↑</button>
        </div>
      </form>
      <div class="home-indicator"><div class="home-bar"></div></div>
    </div>

    <!-- Floating iOS 18 Tapback + Action Overlay -->
    <div class="tap-overlay" id="tapOverlay">
      <div class="tap-stack" id="tapStack" onclick="event.stopPropagation()">
        <div class="tap-picker" id="tapPicker">
          <button type="button" class="tap-opt" data-emoji="❤️" aria-label="Love">❤️</button>
          <button type="button" class="tap-opt" data-emoji="👍" aria-label="Like">👍</button>
          <button type="button" class="tap-opt" data-emoji="👎" aria-label="Dislike">👎</button>
          <button type="button" class="tap-opt" data-emoji="😂" aria-label="Haha">😂</button>
          <button type="button" class="tap-opt" data-emoji="‼️" aria-label="Emphasize">‼️</button>
          <button type="button" class="tap-opt" data-emoji="💀" aria-label="Skull">💀</button>
        </div>
        <div class="tap-actions">
          <button type="button" class="tap-act-btn" id="actReply">↩ Reply</button>
          <button type="button" class="tap-act-btn" id="actAudit">Ask @socrates</button>
          <button type="button" class="tap-act-btn" id="actCopy">Copy</button>
        </div>
      </div>
    </div>

    <!-- Control Center Sheet (Ledger / Team / PM) -->
    <div class="sheet-backdrop" id="sheetBackdrop">
      <div class="sheet" onclick="event.stopPropagation()">
        <div class="sheet-grab"></div>
        <div class="sheet-hdr">
          <span class="sheet-title" id="sheetTitle">MnM Research Console</span>
          <button class="sheet-done" id="sheetClose" type="button">Done</button>
        </div>
        <div class="seg-ctrl" role="tablist">
          <button type="button" class="seg-btn active" data-tab="ledger">Ledger</button>
          <button type="button" class="seg-btn" data-tab="team">Team</button>
          <button type="button" class="seg-btn" data-tab="pm">PM &amp; UI</button>
        </div>
        <div class="tab-pane active" id="pane-ledger">
          <div id="sparkSlot"></div>
          <div class="card" id="ledgerBody" style="padding:2px 14px;">No experiments logged yet.</div>
        </div>
        <div class="tab-pane" id="pane-team">
          <div class="card" id="teamList" style="padding:2px 14px;"></div>
        </div>
        <div class="tab-pane" id="pane-pm">
          <div class="card">
            <div class="kv-k" style="margin-bottom:8px;">Appearance</div>
            <div class="seg-ctrl" style="margin-bottom:0;">
              <button type="button" class="seg-btn active" id="segDark">Dark</button>
              <button type="button" class="seg-btn" id="segLight">Light</button>
            </div>
          </div>
          <div class="card">
            <div class="kv-k" style="margin-bottom:8px;">Quick Manager Directives</div>
            <div class="pm-grid">
              <button type="button" class="ios-btn" data-directive="@gordon-ramsay run a full leakage & split audit on our latest run">Leakage Audit</button>
              <button type="button" class="ios-btn" data-directive="@socrates challenge our strongest claim with pure questions">Socratic Check</button>
              <button type="button" class="ios-btn" data-directive="@einstein find a faster Rust/C++ repo or stronger baseline">Scout SOTA</button>
              <button type="button" class="ios-btn primary" data-directive="@karen @zuck summarize ROI, best verified metric, and whether we should ship or pivot">Ship / Pivot</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Agent Inspector Sheet (Tap any avatar!) -->
    <div class="sheet-backdrop" id="agentBackdrop">
      <div class="sheet" onclick="event.stopPropagation()">
        <div class="sheet-grab"></div>
        <div class="sheet-hdr">
          <span class="sheet-title">Agent Inspector</span>
          <button class="sheet-done" id="agentClose" type="button">Done</button>
        </div>
        <div id="agentBody"></div>
      </div>
    </div>

    <!-- Evidence / Experiment Inspector Sheet (Tap any technical claim!) -->
    <div class="sheet-backdrop" id="evidenceBackdrop">
      <div class="sheet" onclick="event.stopPropagation()">
        <div class="sheet-grab"></div>
        <div class="sheet-hdr">
          <span class="sheet-title" id="evTitle">Supporting Evidence</span>
          <button class="sheet-done" id="evClose" type="button">Done</button>
        </div>
        <div id="evBody"></div>
      </div>
    </div>
  </div>
</div>

<script>
const ORDER = ["einstein", "gordon-ramsay", "socrates", "karen", "zuck"];
const state = {
  data: null,
  filter: null,
  lastSig: "",
  activeMsgId: null,
  replyToId: null,
  headerBuilt: false,
  mentionIdx: 0,
  mentionMatches: [],
  pointer: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
  springs: new WeakMap(),
};

/* ---------- 60fps Damped Spring Physics for Floating Transparent 3D Dots ---------- */
function getSpring(el) {
  let s = state.springs.get(el);
  if (!s) {
    s = { sx: 1, vx: 0, sy: 1, vy: 0, rot: 0, vrot: 0, phase: Math.random() * Math.PI * 2, speed: 1.5 + Math.random() * 0.55 };
    state.springs.set(el, s);
  }
  return s;
}
function boopDot(el, intensity = 1) {
  const s = getSpring(el);
  s.vx += 4.2 * intensity;
  s.vy -= 4.6 * intensity;
  s.vrot += (Math.random() > 0.5 ? 1 : -1) * 140 * intensity;
}
window.addEventListener("pointermove", (e) => { state.pointer.x = e.clientX; state.pointer.y = e.clientY; }, { passive: true });

let lastFrame = performance.now();
function tickSprings(now) {
  const dt = Math.min(0.032, (now - lastFrame) / 1000);
  lastFrame = now;
  const t = now / 1000;
  for (const el of document.querySelectorAll(".live-dot")) {
    const s = getSpring(el);
    const isTyping = el.dataset.typing === "1";
    const k = 220, d = 14;
    s.vx += (-k * (s.sx - 1) - d * s.vx) * dt; s.sx += s.vx * dt;
    s.vy += (-k * (s.sy - 1) - d * s.vy) * dt; s.sy += s.vy * dt;
    s.vrot += (-160 * s.rot - 12 * s.vrot) * dt; s.rot += s.vrot * dt;

    const rect = el.getBoundingClientRect();
    let gx = 0, gy = 0;
    if (rect.width > 0) {
      gx = Math.max(-1, Math.min(1, (state.pointer.x - (rect.left + rect.width / 2)) / 260));
      gy = Math.max(-1, Math.min(1, (state.pointer.y - (rect.top + rect.height / 2)) / 260));
    }
    const breatheY = isTyping ? Math.sin(t * 7.5 + s.phase) * -2.6 : Math.sin(t * s.speed + s.phase) * -1.4;
    const breatheScale = isTyping ? 1 + Math.sin(t * 7.5 + s.phase) * 0.05 : 1 + Math.sin(t * s.speed + s.phase) * 0.022;
    const tilt = (isTyping ? Math.sin(t * 6 + s.phase) * 7 : gx * 6.5) + s.rot;
    el.style.transform = `translate3d(${(gx * 2.2).toFixed(2)}px, ${(gy * 1.4 + breatheY).toFixed(2)}px, 0) rotate(${tilt.toFixed(2)}deg) scale(${(s.sx * breatheScale).toFixed(3)}, ${(s.sy * breatheScale).toFixed(3)})`;
  }
  requestAnimationFrame(tickSprings);
}
requestAnimationFrame(tickSprings);

/* ---------- Helpers ---------- */
function updateClock() {
  const d = new Date();
  document.getElementById("clock").textContent = d.getHours().toString().padStart(2, "0") + ":" + d.getMinutes().toString().padStart(2, "0");
}
updateClock(); setInterval(updateClock, 15000);

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function cleanQuote(s) { return String(s || "").replace(/[`*_]/g, "").replace(/\s+/g, " ").trim(); }
function fmtTokens(n) {
  const num = Number(n || 0);
  if (num >= 1000000) return (num / 1000000).toFixed(2) + "M";
  if (num >= 1000) return (num / 1000).toFixed(1) + "k";
  return String(num);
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
  if (window.katex) { try { return window.katex.renderToString(expr, { displayMode, throwOnError: false }); } catch (e) {} }
  let s = expr;
  s = replaceBalancedCmd(s, "\\text", ([a]) => a);
  s = replaceBalancedCmd(s, "\\mathrm", ([a]) => a);
  s = replaceBalancedCmd(s, "\\sqrt", ([a]) => `√(${a})`);
  s = replaceBalancedCmd(s, "\\frac", (args) => args.length >= 2 ? `(${args[0]}) / (${args[1]})` : args[0]);
  s = esc(s);
  const sym = [
    [/\\sum(?![A-Za-z])/g, "∑"], [/\\prod(?![A-Za-z])/g, "∏"], [/\\cdot(?![A-Za-z])/g, "·"], [/\\times(?![A-Za-z])/g, "×"],
    [/\\pm(?![A-Za-z])/g, "±"], [/\\approx(?![A-Za-z])/g, "≈"], [/\\le(?![A-Za-z])/g, "≤"], [/\\ge(?![A-Za-z])/g, "≥"],
    [/\\to(?![A-Za-z])/g, "→"], [/\\lambda(?![A-Za-z])/g, "λ"], [/\\alpha(?![A-Za-z])/g, "α"], [/\\beta(?![A-Za-z])/g, "β"],
    [/\*/g, "·"],
  ];
  for (const [re, rep] of sym) s = s.replace(re, rep);
  return s.replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>").replace(/\^([A-Za-z0-9]+)/g, "<sup>$1</sup>")
          .replace(/_\{([^}]+)\}/g, "<sub>$1</sub>").replace(/_([A-Za-z0-9]+)/g, "<sub>$1</sub>");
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
  s = s.replace(/(^|\s)(@(?:zuck|einstein|gordon-ramsay|socrates|karen))\b/gi, (_, pre, tag) => {
    const id = tag.slice(1).toLowerCase();
    return `${pre}<span class="mention-tag" data-inspect-agent="${id}">${tag}</span>`;
  });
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
        if (!t) { if (inList) { out.push("</ul>"); inList = false; } continue; }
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

function getAgentInfo(id) {
  const m = state.data?.members?.[id] || {};
  const live = state.data?.agents?.[id] || {};
  const isTyping = (state.data?.typing || []).includes(id);
  const status = isTyping ? "working" : (live.status || "idle");
  return {
    id,
    name: m.name || id,
    role: m.role || "",
    avatar: m.avatar || "/avatars/zuck.png",
    model: live.model || m.default_model || "Default",
    provider: live.provider || m.default_provider || "Local",
    task: live.task || m.default_task || "Standing by",
    status,
    tokens: Number(live.tokens || ((live.tokens_in || 0) + (live.tokens_out || 0)) || 0),
    tokens_in: Number(live.tokens_in || 0),
    tokens_out: Number(live.tokens_out || 0),
    updated_at: live.updated_at || "",
  };
}

function detectLinkedExps(msg) {
  const ids = new Set();
  if (msg.exp_id) ids.add(msg.exp_id);
  const rows = state.data?.ledger?.rows || [];
  const text = String(msg.text || "");
  for (const r of rows) {
    if (r.exp_id && new RegExp(`\\b${r.exp_id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
      ids.add(r.exp_id);
    }
  }
  return [...ids];
}

/* ---------- Header, Team & Ledger ---------- */
function renderHeader(data) {
  document.getElementById("groupTitle").textContent = data.title || "MnM";
  const stack = document.getElementById("avatarStack");
  if (!state.headerBuilt) {
    state.headerBuilt = true;
    stack.innerHTML = "";
    for (const id of ORDER) {
      const m = data.members[id];
      if (!m) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dot-btn";
      btn.dataset.who = id;
      btn.title = `${m.name} — tap to inspect model, tokens & task`;
      const img = document.createElement("img");
      img.className = "live-dot";
      img.src = m.avatar;
      img.alt = m.name;
      const pip = document.createElement("span");
      pip.className = "dot-status-pip";
      btn.appendChild(img);
      btn.appendChild(pip);
      btn.onclick = (e) => {
        e.stopPropagation();
        boopDot(img, 1.15);
        openAgentInspector(id);
      };
      stack.appendChild(btn);
    }
  }

  const typingSet = new Set(data.typing || []);
  let busyCount = 0;
  stack.querySelectorAll(".dot-btn").forEach((btn) => {
    const id = btn.dataset.who;
    const info = getAgentInfo(id);
    const busy = typingSet.has(id) || info.status === "working" || info.status === "auditing";
    if (busy) busyCount++;
    btn.classList.toggle("dim", Boolean(state.filter && state.filter !== id));
    btn.classList.toggle("busy", busy);
    const img = btn.querySelector("img");
    if (img) img.dataset.typing = typingSet.has(id) ? "1" : "0";
  });

  // Compact live status pill in header
  const pill = document.getElementById("livePill");
  const ledger = data.ledger;
  const parts = [];
  if (ledger?.best) {
    parts.push(`<span class="best-tag">${esc(ledger.metric)} ${Number(ledger.best.metric_val).toFixed(4)}</span>`);
    parts.push(`${ledger.rows.length} runs`);
  }
  parts.push(busyCount ? `${busyCount} active` : "5 agents");
  pill.innerHTML = parts.join(" · ");

  const fbar = document.getElementById("filterBar");
  if (state.filter && data.members[state.filter]) {
    document.getElementById("filterLabel").textContent = `Filtering: ${data.members[state.filter].name}`;
    fbar.classList.add("active");
  } else {
    fbar.classList.remove("active");
  }

  // Team roster inside Control Center sheet
  const teamList = document.getElementById("teamList");
  teamList.innerHTML = ORDER.map((id) => {
    const info = getAgentInfo(id);
    return `<div class="team-row" onclick="openAgentInspector('${id}')">
      <img src="${info.avatar}" alt="${esc(info.name)}" />
      <div class="team-meta">
        <div class="team-top">
          <strong>${esc(info.name)}</strong>
          <span style="font-size:11px;color:var(--muted);font-family:ui-monospace,Consolas,monospace;">${esc(info.model)} · ${fmtTokens(info.tokens)} tok</span>
        </div>
        <div class="team-task">${esc(info.status.toUpperCase())} · ${esc(info.task)}</div>
      </div>
    </div>`;
  }).join("");
}

function setFilter(who) {
  state.filter = who;
  renderAll(state.data, true, true);
}

function renderSparkline(ledger) {
  const kept = (ledger.rows || []).filter(r => r.decision === "KEEP" || r.decision === "BASELINE");
  if (kept.length < 2) return "";
  const vals = kept.map(r => Number(r.metric_val));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = (hi - lo) || 1e-6;
  const W = 340, H = 56, pad = 6;
  const pts = vals.map((v, i) => [
    (pad + (i / (vals.length - 1)) * (W - 2 * pad)).toFixed(1),
    (pad + (1 - (v - lo) / span) * (H - 2 * pad)).toFixed(1),
  ]);
  const poly = pts.map(p => p.join(",")).join(" ");
  const dots = pts.map((p, i) =>
    `<circle cx="${p[0]}" cy="${p[1]}" r="${i === pts.length - 1 ? 3.5 : 2.3}" fill="${i === pts.length - 1 ? "#30d158" : "#0a84ff"}"/>`
  ).join("");
  return `<div class="card" style="padding:12px 14px 8px;">
    <div class="spark-meta"><span>${esc(ledger.metric)} (${esc(ledger.goal)})</span><span>${lo.toFixed(4)} – ${hi.toFixed(4)}</span></div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="56" style="display:block">
      <polyline fill="none" stroke="#0a84ff" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${poly}"/>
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
  spark.innerHTML = renderSparkline(ledger);
  let html = "";
  for (const r of ledger.rows.slice(-14).reverse()) {
    const std = r.metric_std ? ` ±${Number(r.metric_std).toFixed(4)}` : "";
    const sec = r.secondary ? ` · ${esc(r.secondary)}` : "";
    const alarm = r.karen_alarm || "OK";
    html += `<div class="ledger-row" onclick="openExperimentEvidence('${esc(r.exp_id)}')">
      <div class="ledger-top">
        <span><strong>${esc(r.exp_id)}</strong> (${esc(r.scale || "full")})</span>
        <span class="dec-${esc(r.decision)}">${Number(r.metric_val).toFixed(4)}${std} · ${esc(r.decision)} ›</span>
      </div>
      <div class="ledger-hyp">${esc(r.hypothesis)} (${Number(r.wall_s).toFixed(2)}s${sec}${alarm !== "OK" ? " · " + esc(alarm) : ""})</div>
    </div>`;
  }
  body.innerHTML = html;
}

/* ---------- Zero-Flicker Incremental Feed Rendering ---------- */
function renderTapbacksHtml(reacts) {
  if (!reacts || !reacts.length) return "";
  return `<div class="tapbacks">${reacts.map(r =>
    `<span class="tapback${r.who === "user" ? " mine" : ""}" title="${esc(r.who)}">${esc(r.emoji)}</span>`
  ).join("")}</div>`;
}

function renderClaimsHtml(msg) {
  const expIds = detectLinkedExps(msg);
  const rows = state.data?.ledger?.rows || [];
  const chips = [];
  for (const eid of expIds) {
    const r = rows.find(x => x.exp_id === eid);
    const dec = r ? r.decision : "EVIDENCE";
    const dotCls = dec === "KEEP" || dec === "BASELINE" ? "" : (dec === "NOISE_REVERT" ? " warn" : " kill");
    const label = r ? `${eid} · ${Number(r.metric_val).toFixed(4)} ${dec}` : eid;
    chips.push(`<button type="button" class="claim-chip" data-ev-exp="${esc(eid)}" data-ev-msg="${esc(msg.id)}"><span class="claim-dot${dotCls}"></span>${esc(label)} ›</button>`);
  }
  if (!expIds.length && (msg.evidence || msg.artifact)) {
    chips.push(`<button type="button" class="claim-chip" data-ev-msg="${esc(msg.id)}"><span class="claim-dot"></span>Inspect evidence ›</button>`);
  }
  return chips.length ? `<div class="claim-bar">${chips.join("")}</div>` : "";
}

function renderFeed(data, forceScroll, fullRebuild = false) {
  const feed = document.getElementById("feed");
  const nearBottom = (feed.scrollHeight - feed.scrollTop - feed.clientHeight) < 110;
  const msgs = (data.messages || []).filter(m => !state.filter || m.who === state.filter || m.who === "system");
  const msgById = Object.fromEntries((data.messages || []).map(m => [m.id, m]));

  feed.querySelectorAll(".typing-row").forEach(el => el.remove());

  if (fullRebuild || !feed.children.length) {
    feed.innerHTML = "";
    if (msgs.length) {
      const t0 = msgs.find(m => m.time)?.time || "";
      const tb = document.createElement("div");
      tb.className = "time-block";
      tb.innerHTML = `<div class="time-kind">iMessage</div><div class="time-stamp">Today ${esc(t0)}</div>`;
      feed.appendChild(tb);
    }
  }

  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const prev = i > 0 ? msgs[i - 1] : null;
    const next = i < msgs.length - 1 ? msgs[i + 1] : null;
    const clusterStart = !prev || prev.who !== m.who;
    const clusterEnd = !next || next.who !== m.who;
    const member = data.members[m.who] || { name: m.who, side: "left", avatar: "/avatars/zuck.png" };
    const isRight = member.side === "right";
    const reacts = m.reactions || [];

    const existing = feed.querySelector(`[data-rowid="${CSS.escape(m.id)}"]`);
    if (existing) {
      existing.classList.toggle("tail", clusterEnd);
      existing.classList.toggle("has-tapbacks", reacts.length > 0);
      const wrap = existing.querySelector(".bubble-wrap");
      if (wrap) {
        const nextSig = JSON.stringify(reacts);
        if (wrap.dataset.tapSig !== nextSig) {
          wrap.dataset.tapSig = nextSig;
          wrap.querySelector(".tapbacks")?.remove();
          if (reacts.length) wrap.insertAdjacentHTML("afterbegin", renderTapbacksHtml(reacts));
        }
      }
      const oldRec = existing.querySelector(".receipt");
      const wantRec = isRight && i === msgs.length - 1;
      if (wantRec && !oldRec) existing.querySelector(".col")?.insertAdjacentHTML("beforeend", `<div class="receipt">Delivered</div>`);
      else if (!wantRec && oldRec) oldRec.remove();
      continue;
    }

    if (m.who === "system") {
      const note = document.createElement("div");
      note.className = "sys-note"; note.dataset.rowid = m.id; note.textContent = m.text;
      feed.appendChild(note);
      continue;
    }

    const row = document.createElement("div");
    row.dataset.rowid = m.id;
    row.className = [
      "row", isRight ? "right" : "left", m.who === "user" ? "user-msg" : "",
      clusterStart ? "cluster-start" : "", clusterEnd ? "tail" : "",
      reacts.length ? "has-tapbacks" : "", !fullRebuild ? "enter" : "",
    ].filter(Boolean).join(" ");

    const replyObj = m.reply_to ? msgById[m.reply_to] : null;
    const replyHtml = replyObj ? `<div class="reply-quote">${esc(cleanQuote(replyObj.text).slice(0, 56))}</div>` : "";
    const nameHtml = (!isRight && clusterStart) ? `<div class="sender-name" onclick="openAgentInspector('${esc(m.who)}')">${esc(member.name)}</div>` : "";
    const avHtml = !isRight
      ? `<div class="av-slot">${clusterEnd ? `<img class="msg-dot live-dot" src="${member.avatar}" alt="${esc(member.name)}" title="Tap to inspect ${esc(member.name)}" onclick="boopDot(this, 1.2); openAgentInspector('${esc(m.who)}')" />` : ""}</div>`
      : "";
    const receiptHtml = (isRight && i === msgs.length - 1) ? `<div class="receipt">Delivered</div>` : "";

    row.innerHTML = `
      ${avHtml}
      <div class="col" data-msgid="${esc(m.id)}">
        ${nameHtml}
        ${replyHtml}
        <div class="bubble-wrap" data-tap-sig='${esc(JSON.stringify(reacts))}'>
          ${renderTapbacksHtml(reacts)}
          <div class="bubble">${renderText(m.text)}${renderClaimsHtml(m)}</div>
        </div>
        ${receiptHtml}
      </div>`;

    // Wire clickable @mentions and evidence chips inside the bubble
    row.querySelectorAll("[data-inspect-agent]").forEach((el) => {
      el.onclick = (e) => { e.stopPropagation(); openAgentInspector(el.dataset.inspectAgent); };
    });
    row.querySelectorAll(".claim-chip").forEach((chip) => {
      chip.onclick = (e) => {
        e.stopPropagation();
        openEvidenceDrawer(chip.dataset.evMsg, chip.dataset.evExp || null);
      };
    });

    const bub = row.querySelector(".bubble");
    bub.onclick = (e) => {
      if (window.getSelection()?.toString()) return;
      e.stopPropagation();
      openTapback(m.id, row, bub);
    };

    feed.appendChild(row);
  }

  for (const who of (data.typing || [])) {
    const member = data.members[who];
    if (!member) continue;
    const row = document.createElement("div");
    row.className = "row left cluster-start tail typing-row enter";
    row.innerHTML = `
      <div class="av-slot"><img class="msg-dot live-dot" data-typing="1" src="${member.avatar}" alt="${esc(member.name)}" onclick="boopDot(this, 1.2); openAgentInspector('${esc(who)}')" /></div>
      <div class="col">
        <div class="sender-name" onclick="openAgentInspector('${esc(who)}')">${esc(member.name)}</div>
        <div class="typing-bubble"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>
      </div>`;
    feed.appendChild(row);
  }

  if (nearBottom || forceScroll) {
    feed.scrollTo({ top: feed.scrollHeight, behavior: fullRebuild ? "auto" : "smooth" });
  }
}

function renderAll(data, forceScroll = false, fullRebuild = false) {
  if (!data) return;
  renderHeader(data);
  renderLedger(data.ledger);
  renderFeed(data, forceScroll, fullRebuild);
}

/* ---------- Agent Inspector Sheet ---------- */
const agentBackdrop = document.getElementById("agentBackdrop");
window.openAgentInspector = (id) => {
  sheetBackdrop.classList.remove("open");
  evidenceBackdrop.classList.remove("open");
  const info = getAgentInfo(id);
  const totalTok = ORDER.reduce((acc, k) => acc + getAgentInfo(k).tokens, 0) || 1;
  const share = Math.min(100, Math.round((info.tokens / totalTok) * 100));
  const msgCount = (state.data?.messages || []).filter(m => m.who === id).length;
  const isBusy = info.status === "working" || info.status === "auditing";

  document.getElementById("agentBody").innerHTML = `
    <div class="card">
      <div class="agent-hero">
        <img class="live-dot" data-typing="${isBusy ? "1" : "0"}" src="${info.avatar}" alt="${esc(info.name)}" onclick="boopDot(this, 1.35)" />
        <div>
          <div class="agent-name">${esc(info.name)}</div>
          <div class="agent-role">${esc(info.role)}</div>
          <span class="status-pill${isBusy ? "" : " idle"}">${esc(info.status)}</span>
        </div>
      </div>
      <div class="kv-grid">
        <div class="kv"><div class="kv-k">Model</div><div class="kv-v">${esc(info.model)}</div></div>
        <div class="kv"><div class="kv-k">Provider</div><div class="kv-v">${esc(info.provider)}</div></div>
        <div class="kv"><div class="kv-k">Tokens Used</div><div class="kv-v">${fmtTokens(info.tokens)} (${share}%)</div></div>
        <div class="kv"><div class="kv-k">Messages</div><div class="kv-v">${msgCount}</div></div>
      </div>
      <div class="tok-bar-bg"><div class="tok-bar-fill" style="width:${Math.max(4, share)}%"></div></div>
      <div class="kv" style="margin-top:10px;">
        <div class="kv-k">Current Task</div>
        <div class="kv-v" style="font-family:inherit;font-weight:500;font-size:13.5px;margin-top:4px;">${esc(info.task)}</div>
      </div>
      <div class="btn-row">
        <button type="button" class="ios-btn" id="agFilterBtn">${state.filter === id ? "Show All" : "Filter Chat"}</button>
        <button type="button" class="ios-btn primary" id="agMentionBtn">@Mention ${esc(info.name.split(" ")[0])}</button>
      </div>
    </div>`;

  document.getElementById("agFilterBtn").onclick = () => {
    setFilter(state.filter === id ? null : id);
    agentBackdrop.classList.remove("open");
  };
  document.getElementById("agMentionBtn").onclick = () => {
    agentBackdrop.classList.remove("open");
    insertMention(id);
  };
  agentBackdrop.classList.add("open");
};
document.getElementById("agentClose").onclick = () => agentBackdrop.classList.remove("open");
agentBackdrop.onclick = () => agentBackdrop.classList.remove("open");

/* ---------- Technical Claim & Experiment Evidence Sheet ---------- */
const evidenceBackdrop = document.getElementById("evidenceBackdrop");
window.openExperimentEvidence = (expId) => openEvidenceDrawer(null, expId);

function openEvidenceDrawer(msgId, expId) {
  sheetBackdrop.classList.remove("open");
  agentBackdrop.classList.remove("open");
  const msg = msgId ? (state.data?.messages || []).find(m => m.id === msgId) : null;
  const rows = state.data?.ledger?.rows || [];
  const row = expId ? rows.find(r => r.exp_id === expId) : null;
  const metric = state.data?.ledger?.metric || "metric";

  document.getElementById("evTitle").textContent = row ? `Experiment ${row.exp_id}` : "Claim Evidence";
  let html = "";
  if (row) {
    const gap = row.train_val ? (Math.abs(Number(row.metric_val) - Number(row.train_val))).toFixed(4) : "—";
    const metricLabel = /^val[_ -]/i.test(metric) ? metric.replace(/_/g, " ") : `Val ${metric.replace(/_/g, " ")}`;
    html += `<div class="card">
      <div class="ledger-top" style="margin-bottom:6px;">
        <strong>${esc(row.exp_id)} · ${esc(row.scale || "full")} (${esc(row.n_seeds || "1")} seeds)</strong>
        <span class="dec-${esc(row.decision)}">${esc(row.decision)}</span>
      </div>
      <div style="font-size:13.5px;color:var(--muted);line-height:1.4;">${esc(row.hypothesis)}</div>
      <div class="kv-grid">
        <div class="kv"><div class="kv-k">${esc(metricLabel)}</div><div class="kv-v">${Number(row.metric_val).toFixed(4)}</div></div>
        <div class="kv"><div class="kv-k">Train / Gap</div><div class="kv-v">${row.train_val ? Number(row.train_val).toFixed(4) : "—"} (Δ${gap})</div></div>
        <div class="kv"><div class="kv-k">Secondary</div><div class="kv-v">${esc(row.secondary || "—")}</div></div>
        <div class="kv"><div class="kv-k">p-value / Wall</div><div class="kv-v">${row.p_value ? "p=" + Number(row.p_value).toFixed(4) : "—"} · ${Number(row.wall_s).toFixed(2)}s</div></div>
        <div class="kv"><div class="kv-k">Leak Audited</div><div class="kv-v">${esc((row.leak_checked || "no").toUpperCase())}</div></div>
        <div class="kv"><div class="kv-k">Git SHA</div><div class="kv-v">${esc(row.git_sha || "—")}</div></div>
      </div>
      <div class="kv" style="margin-top:10px;">
        <div class="kv-k">Auto-Karen Watchdog</div>
        <div class="kv-v" style="font-size:12.5px;">${esc(row.karen_alarm || "OK")}</div>
      </div>
    </div>`;
  }
  if (msg && (msg.evidence || msg.artifact)) {
    html += `<div class="card">
      <div class="kv-k" style="margin-bottom:6px;">Supporting Proof</div>
      ${msg.evidence ? `<div style="font-size:13.5px;line-height:1.45;">${esc(msg.evidence)}</div>` : ""}
      ${msg.artifact ? `<div class="kv" style="margin-top:8px;"><div class="kv-k">Artifact</div><div class="kv-v" style="font-size:12px;">${esc(msg.artifact)}</div></div>` : ""}
    </div>`;
  }
  const targetLabel = row ? row.exp_id : "this claim";
  html += `<div class="btn-row">
    <button type="button" class="ios-btn" id="evAskGordon">Ask @gordon-ramsay</button>
    <button type="button" class="ios-btn primary" id="evAskSocrates">Ask @socrates</button>
  </div>`;
  document.getElementById("evBody").innerHTML = html;
  document.getElementById("evAskGordon").onclick = () => {
    evidenceBackdrop.classList.remove("open");
    prefillComposer(`@gordon-ramsay audit ${targetLabel} for leakage or unfair baselines `);
  };
  document.getElementById("evAskSocrates").onclick = () => {
    evidenceBackdrop.classList.remove("open");
    prefillComposer(`@socrates question ${targetLabel} — what could still be wrong or missing? `);
  };
  evidenceBackdrop.classList.add("open");
}
document.getElementById("evClose").onclick = () => evidenceBackdrop.classList.remove("open");
evidenceBackdrop.onclick = () => evidenceBackdrop.classList.remove("open");

/* ---------- Floating iOS 18 Tapback & Message Actions ---------- */
const tapOverlay = document.getElementById("tapOverlay");
const tapStack = document.getElementById("tapStack");
let spotlightRow = null;

function openTapback(msgId, rowEl, bubbleEl) {
  closeTapback();
  state.activeMsgId = msgId;
  spotlightRow = rowEl;
  rowEl.classList.add("spotlight");

  const phoneRect = document.getElementById("phone").getBoundingClientRect();
  const bRect = bubbleEl.getBoundingClientRect();
  const stackW = 266;
  let left = (bRect.left - phoneRect.left) + (bRect.width / 2) - (stackW / 2);
  left = Math.max(12, Math.min(phoneRect.width - stackW - 12, left));
  let top = (bRect.top - phoneRect.top) - 98;
  if (top < 118) top = (bRect.bottom - phoneRect.top) + 10;

  tapStack.style.left = `${left}px`;
  tapStack.style.top = `${top}px`;
  tapOverlay.classList.add("open");
}
function closeTapback() {
  tapOverlay.classList.remove("open");
  if (spotlightRow) { spotlightRow.classList.remove("spotlight"); spotlightRow = null; }
  state.activeMsgId = null;
}
tapOverlay.onclick = closeTapback;

tapStack.querySelectorAll(".tap-opt").forEach((btn) => {
  btn.onclick = async () => {
    const id = state.activeMsgId;
    const emoji = btn.dataset.emoji;
    closeTapback();
    if (!id) return;
    const msg = (state.data?.messages || []).find(m => m.id === id);
    if (msg) {
      msg.reactions = [...(msg.reactions || []), { who: "user", emoji }];
      renderFeed(state.data, false, false);
    }
    await fetch("/api/react", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, who: "user", emoji }),
    });
    poll(true);
  };
});

document.getElementById("actReply").onclick = () => {
  const msg = (state.data?.messages || []).find(m => m.id === state.activeMsgId);
  closeTapback();
  if (!msg) return;
  state.replyToId = msg.id;
  const whoName = state.data?.members?.[msg.who]?.name || msg.who;
  document.getElementById("replyText").innerHTML = `Replying to <strong>${esc(whoName)}</strong>: ${esc(cleanQuote(msg.text).slice(0, 44))}`;
  document.getElementById("replyBanner").classList.add("open");
  msgInput.focus();
};
document.getElementById("actAudit").onclick = () => {
  const msg = (state.data?.messages || []).find(m => m.id === state.activeMsgId);
  closeTapback();
  if (!msg) return;
  prefillComposer(`@socrates challenge this: "${cleanQuote(msg.text).slice(0, 64)}" `);
};
document.getElementById("actCopy").onclick = () => {
  const msg = (state.data?.messages || []).find(m => m.id === state.activeMsgId);
  closeTapback();
  if (msg && navigator.clipboard) navigator.clipboard.writeText(msg.text).catch(() => {});
};
document.getElementById("replyCancel").onclick = () => {
  state.replyToId = null;
  document.getElementById("replyBanner").classList.remove("open");
};

/* ---------- @Mention Autocomplete & Composer ---------- */
const msgInput = document.getElementById("msgInput");
const sendBtn = document.getElementById("sendBtn");
const mentionMenu = document.getElementById("mentionMenu");

function prefillComposer(text) {
  msgInput.value = text;
  sendBtn.classList.toggle("empty", !text.trim());
  msgInput.focus();
}
function insertMention(id) {
  const v = msgInput.value;
  const replaced = v.replace(/(^|\s)@[a-z0-9-]*$/i, `$1@${id} `);
  msgInput.value = replaced === v ? (v ? v.trimEnd() + ` @${id} ` : `@${id} `) : replaced;
  mentionMenu.classList.remove("open");
  sendBtn.classList.remove("empty");
  msgInput.focus();
}
function updateMentionMenu() {
  const m = /(?:^|\s)@([a-z0-9-]*)$/i.exec(msgInput.value);
  if (!m) { mentionMenu.classList.remove("open"); return; }
  const q = m[1].toLowerCase();
  const matches = ORDER.filter(id => id.includes(q) || (state.data?.members?.[id]?.name || "").toLowerCase().includes(q));
  state.mentionMatches = matches;
  if (!matches.length) { mentionMenu.classList.remove("open"); return; }
  state.mentionIdx = Math.min(state.mentionIdx, matches.length - 1);
  mentionMenu.innerHTML = matches.map((id, idx) => {
    const info = getAgentInfo(id);
    return `<button type="button" class="mention-item${idx === state.mentionIdx ? " sel" : ""}" data-id="${id}">
      <img src="${info.avatar}" alt="${esc(info.name)}" />
      <span class="m-name">@${id}</span>
      <span class="m-sub">${esc(info.model)}</span>
    </button>`;
  }).join("");
  mentionMenu.querySelectorAll(".mention-item").forEach((el) => {
    el.onmousedown = (e) => { e.preventDefault(); insertMention(el.dataset.id); };
  });
  mentionMenu.classList.add("open");
}

msgInput.addEventListener("input", () => {
  sendBtn.classList.toggle("empty", !msgInput.value.trim());
  updateMentionMenu();
});
msgInput.addEventListener("keydown", (e) => {
  if (!mentionMenu.classList.contains("open")) return;
  if (e.key === "ArrowDown") { e.preventDefault(); state.mentionIdx = (state.mentionIdx + 1) % state.mentionMatches.length; updateMentionMenu(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); state.mentionIdx = (state.mentionIdx - 1 + state.mentionMatches.length) % state.mentionMatches.length; updateMentionMenu(); }
  else if (e.key === "Tab" || e.key === "Enter") {
    if (state.mentionMatches.length) { e.preventDefault(); insertMention(state.mentionMatches[state.mentionIdx]); }
  } else if (e.key === "Escape") { mentionMenu.classList.remove("open"); }
});
document.getElementById("atBtn").onclick = () => {
  if (!/(?:^|\s)@[a-z0-9-]*$/i.test(msgInput.value)) {
    msgInput.value = msgInput.value ? msgInput.value.trimEnd() + " @" : "@";
  }
  msgInput.focus();
  updateMentionMenu();
};

async function sendUserMessage(text, replyTo = null) {
  const mentions = [...text.matchAll(/@(zuck|einstein|gordon-ramsay|socrates|karen)\b/gi)].map(m => m[1].toLowerCase());
  if (state.data) {
    const optMsg = { id: "opt_" + Date.now(), who: "user", text, time: document.getElementById("clock").textContent };
    if (replyTo) optMsg.reply_to = replyTo;
    state.data.messages = [...(state.data.messages || []), optMsg];
    renderFeed(state.data, true, false);
  }
  await fetch("/api/user-message", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, reply_to: replyTo, mentions }),
  });
  state.lastSig = "";
  poll(true);
}

document.getElementById("composer").onsubmit = async (e) => {
  e.preventDefault();
  const text = msgInput.value.trim();
  if (!text) return;
  const replyTo = state.replyToId;
  msgInput.value = "";
  sendBtn.classList.add("empty");
  mentionMenu.classList.remove("open");
  state.replyToId = null;
  document.getElementById("replyBanner").classList.remove("open");
  await sendUserMessage(text, replyTo);
};

/* ---------- Control Center Sheet Tabs, Theme & Quick PM Directives ---------- */
const sheetBackdrop = document.getElementById("sheetBackdrop");
document.getElementById("hdrCenter").onclick = () => sheetBackdrop.classList.add("open");
document.getElementById("sheetClose").onclick = () => sheetBackdrop.classList.remove("open");
sheetBackdrop.onclick = () => sheetBackdrop.classList.remove("open");
document.getElementById("filterClear").onclick = () => setFilter(null);

sheetBackdrop.querySelectorAll("[data-tab]").forEach((btn) => {
  btn.onclick = () => {
    const tab = btn.dataset.tab;
    sheetBackdrop.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("active", b === btn));
    sheetBackdrop.querySelectorAll(".tab-pane").forEach(p => p.classList.toggle("active", p.id === `pane-${tab}`));
  };
});

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.getElementById("segDark").classList.toggle("active", theme === "dark");
  document.getElementById("segLight").classList.toggle("active", theme === "light");
}
document.getElementById("segDark").onclick = () => setTheme("dark");
document.getElementById("segLight").onclick = () => setTheme("light");

document.querySelectorAll("[data-directive]").forEach((btn) => {
  btn.onclick = async () => {
    sheetBackdrop.classList.remove("open");
    await sendUserMessage(btn.dataset.directive, null);
  };
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeTapback();
    mentionMenu.classList.remove("open");
    sheetBackdrop.classList.remove("open");
    agentBackdrop.classList.remove("open");
    evidenceBackdrop.classList.remove("open");
  }
});

async function poll(force = false) {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const sig = JSON.stringify([data.title, data.messages, data.typing, data.ledger, data.agents]);
    if (force || sig !== state.lastSig) {
      const firstLoad = !state.lastSig;
      state.lastSig = sig;
      state.data = data;
      renderAll(data, firstLoad, firstLoad);
    }
  } catch (e) {}
}

window.addEventListener("load", () => { if (state.data) renderAll(state.data, false, true); });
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
        "agents": agents,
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
            if parsed.path.startswith("/avatars/"):
                fname = os.path.basename(parsed.path)
                stem = Path(fname).stem
                fpath = AVATARS_DIR / fname
                if not fpath.exists():
                    for ext in (".png", ".webp", ".jpg", ".jpeg", ".svg"):
                        cand = AVATARS_DIR / (stem + ext)
                        if cand.exists():
                            fpath = cand
                            break
                if fpath.exists() and fpath.is_file():
                    ctype = "image/svg+xml" if fpath.suffix.lower() == ".svg" else (mimetypes.guess_type(str(fpath))[0] or "image/png")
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
                    mentions = data.get("mentions") or [
                        m.lower() for m in re.findall(r"@(zuck|einstein|gordon-ramsay|socrates|karen)\b", text, flags=re.I)
                    ]
                    msg = {
                        "id": f"u_{int(time.time()*1000)}",
                        "who": "user",
                        "text": text,
                        "time": time.strftime("%H:%M", time.localtime()),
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
