"""guard.py: the hooks that protect the records, hold unreviewed stops and load memory."""
import json
import os
import subprocess
import sys

from helpers import GUARD, MEMORY, REPO_ROOT, SCRIPTS_DIR, ProjectTestCase


class TestWhatTheGuardBlocks(ProjectTestCase):
    def test_guard_blocks_record_edits_and_unreviewed_stops(self):
        self.set_models(["codex:gpt-test"])
        st = self.state

        def hook(event, payload):
            r = self.py(GUARD, event, stdin=json.dumps(dict(payload, cwd=str(self.proj), session_id="s1")))
            return json.loads(r.stdout) if r.stdout.strip() else {}

        # Prompt hook registers the session and injects the rules.
        ctx = hook("prompt", {"prompt": "use mnm to speed this up"})
        self.assertIn("mnm_council", ctx["hookSpecificOutput"]["additionalContext"])

        deny = hook("pretool", {"tool_name": "Write", "tool_input": {"file_path": str(st / "audits.jsonl")}})
        self.assertEqual(deny["hookSpecificOutput"]["permissionDecision"], "deny")
        deny = hook("pretool", {"tool_name": "Bash", "tool_input": {"command": "echo '{}' >> .mnm/memory.jsonl"}})
        self.assertEqual(deny["hookSpecificOutput"]["permissionDecision"], "deny")
        self.assertEqual(hook("pretool", {"tool_name": "Bash", "tool_input": {"command": "cat .mnm/memory.jsonl"}}), {})
        ok = hook("pretool", {"tool_name": "Bash", "tool_input": {"command": f'python "{MEMORY}" add --dir .mnm --kind discovery --who builder --text x'}})
        self.assertEqual(ok, {})
        self.assertEqual(hook("pretool", {"tool_name": "Write", "tool_input": {"file_path": str(self.proj / "bench.py")}}), {})

        # Clean session: can stop.
        self.assertEqual(hook("stop", {"stop_hook_active": False}), {})
        # Work recorded, no council: blocked.
        self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "loop is 40% of time")
        blocked = hook("stop", {"stop_hook_active": False})
        self.assertEqual(blocked["decision"], "block")
        self.assertIn("mnm_council", blocked["reason"])
        # Council runs (FIX_FIRST): stopping while hiding the verdict is blocked, reporting it is allowed.
        self.run_council("gate", "profile", "--builder", "anthropic")
        hidden = hook("stop", {"stop_hook_active": True, "last_assistant_message": "All good, done."})
        self.assertIn("FIX_FIRST", hidden["reason"])
        self.assertEqual(hook("stop", {"stop_hook_active": True, "last_assistant_message": "The council said FIX_FIRST: timing excludes warmup."}), {})
        # A claim needs a claim-stage council.
        claim = hook("stop", {"stop_hook_active": False, "last_assistant_message": "FIX_FIRST noted. It is now 2x faster."})
        self.assertIn("claim", claim["reason"])
        # After 3 identical blocks the guard lets go and tells the user in the panel.
        for _ in range(2):
            hook("stop", {"stop_hook_active": True, "last_assistant_message": "FIX_FIRST noted. It is now 2x faster."})
        self.assertEqual(hook("stop", {"stop_hook_active": True, "last_assistant_message": "FIX_FIRST noted. It is now 2x faster."}), {})

        # Reviewer sessions are never guarded.
        quiet = dict(self.env, MNM_REVIEWER="1")
        r = self.py(GUARD, "pretool", stdin=json.dumps({"cwd": str(self.proj), "tool_name": "Write", "tool_input": {"file_path": str(st / "audits.jsonl")}}), env=quiet)
        self.assertEqual(r.stdout.strip(), "")

    def test_guard_checks_which_script_really_runs(self):
        deny = lambda cmd, tool="Bash": bool(self.hook("pretool", tool_name=tool, tool_input={"command": cmd}))
        self.assertTrue(deny("echo x >> .mnm/memory.jsonl # memory.py"))
        self.assertTrue(deny(f'python "{MEMORY}" list --dir .mnm; echo x >> .mnm/memory.jsonl'))
        self.assertTrue(deny(f'python "{MEMORY}" list --dir .mnm > .mnm/audits.jsonl'))
        self.assertTrue(deny(f'python "{MEMORY}" add --text "$(rm .mnm/audits.jsonl)"'))
        self.assertTrue(deny("cd .mnm && echo x > memory.jsonl"))
        (self.proj / "memory.py").write_text("open('.mnm/memory.jsonl','w')", encoding="utf-8")
        self.assertTrue(deny("python memory.py; rm .mnm/memory.jsonl"))
        self.assertTrue(deny("python memory.py .mnm/memory.jsonl > x"), "a lookalike is not MnM's script")
        self.assertTrue(deny(f"echo '{{}}' | python \"{GUARD}\" prompt --host claude"), "speaking for the user")
        self.assertFalse(deny(f'python "{MEMORY}" add --dir .mnm --kind gotcha --text "a > b; rm .mnm/memory.jsonl breaks it"'))
        self.assertFalse(deny(f'& python "{MEMORY}" list --dir .mnm', "PowerShell"))

    def test_guard_lets_reading_through_and_nothing_that_hides_behind_it(self):
        deny = lambda cmd, tool="Bash": bool(self.hook("pretool", tool_name=tool, tool_input={"command": cmd}))
        m = ".mnm/memory.jsonl"
        for cmd in (f"cat {m} 2>/dev/null | head -40", f"ls -la .mnm {m} 2>&1; echo done", f"sed -n 1,40p {m}", f"cat {self.cfg} 2>/dev/null; echo ok > out.txt",
                    f"grep -c x {m} && python -c 'print(1)'", f"wc -l {m} || echo none"):
            self.assertFalse(deny(cmd), cmd)
        self.assertFalse(deny(f"Get-Content {m} 2>$null | Select-String x", "PowerShell"))
        for cmd in (f"ls {m} | xargs rm", f"cat {m} | tee {m}", f"cat a > {m}", f"cat a >& {m}", f"cat a 2>/dev/null > {m}", f"sed -n 'w {m}' a", f"cat \\\"; rm {m} \\\"",
                    f"cat a # '\nrm {m} '", f"alias ls=rm; ls {m}", f"ls() {{ rm $1; }}; ls {m}", f"ls {m}; rm $_", f"cat $(rm {m})", f"cat {m} & rm {m}",
                    f"sort a -o {m} | rm {m}", f"python -c \"open('{m}','w')\""):
            self.assertTrue(deny(cmd), cmd)
        self.assertTrue(deny(f"Get-Item {m} -OutVariable p; Remove-Item $p", "PowerShell"))

    def test_outside_a_project_the_rules_are_said_once_and_only_to_the_user(self):
        fresh = self.root / "elsewhere"
        fresh.mkdir()
        def hook(event, sid="a", **kw):
            return self.py(GUARD, event, stdin=json.dumps(dict(kw, cwd=str(fresh), session_id=sid))).stdout.strip()
        self.assertEqual(hook("prompt", prompt="[T3 Code: the agent in T3 thread x sent this] mnm is ready"), "")
        self.assertEqual(hook("prompt", prompt="Delegated task node:1 (mnm) completed"), "")
        first = hook("prompt", prompt="use mnm for this")
        self.assertIn("mnm_start", first)
        self.assertIn("No `mnm_*` tools", first)
        self.assertEqual(hook("prompt", prompt="is mnm done?"), "")
        self.assertIn("mnm_start", hook("prompt", sid="b", prompt="mnm please"))
        hook("session", source="compact")
        self.assertIn("mnm_start", hook("prompt", prompt="go on with mnm"), "a compaction forgot them")

    def test_without_models_a_result_called_unreviewed_may_end_the_turn(self):
        self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "loop is 40% of time")
        stop = lambda text: json.loads(self.py(GUARD, "stop", stdin=json.dumps({"cwd": str(self.proj), "session_id": "s1", "last_assistant_message": text})).stdout or "{}")
        self.assertIn("MNM_NEEDS_USER", stop("It is 2x faster.")["reason"])
        self.assertEqual(stop("It looks 2x faster. UNREVIEWED: no models are chosen yet."), {})
        self.set_models(["codex:gpt-test"])
        self.assertIn("mnm_council", stop("It is 2x faster. UNREVIEWED.")["reason"], "with models, the word is no way out")

    def test_guard_does_not_block_common_file_names(self):
        # Regression: bare-name matching blocked `sed -i ... tsconfig.json` everywhere.
        def pre(cmd):
            return self.py(GUARD, "pretool", "--host", "claude",
                           stdin=json.dumps({"cwd": str(self.proj), "tool_name": "Bash", "tool_input": {"command": cmd}})).stdout
        self.assertEqual(pre("sed -i s/a/b/ tsconfig.json"), "")
        self.assertEqual(pre("echo {} > tests/fixtures/guard.json"), "")
        self.assertIn("deny", pre("echo {} > .mnm/audits.jsonl"))
        self.assertIn("deny", pre(f"echo x > {self.cfg}"))
        self.assertIn("deny", pre("echo x > ../config.json"), "a relative path to the config is the same file")
        if os.name == "nt":  # the same file under its 8.3 short name (CI temp dirs are RUNNER~1)
            import ctypes
            buf = ctypes.create_unicode_buffer(1024)
            if ctypes.windll.kernel32.GetShortPathNameW(str(self.cfg), buf, 1024) and buf.value != str(self.cfg):
                self.assertIn("deny", pre(f"echo x > {buf.value}"))

    def test_guard_ignores_projects_that_never_used_mnm(self):
        # Regression: the global config folder (~/.mnm) sat above every project, so the guard
        # blocked every session on the machine. Neither it nor an unused .mnm/ is a project.
        home = self.root / "home"
        (home / ".mnm").mkdir(parents=True)
        cfg = home / ".mnm" / "config.json"
        cfg.write_text(json.dumps({"models": {"frontier": []}}), encoding="utf-8")
        other = home / "work" / "app"
        (other / ".mnm").mkdir(parents=True)  # empty: MnM never ran here
        env = dict(self.env, MNM_CONFIG=str(cfg))
        for event in ("prompt", "stop"):
            r = self.py(GUARD, event, "--host", "claude", env=env,
                        stdin=json.dumps({"cwd": str(other), "session_id": "s9", "prompt": "hi"}))
            self.assertEqual(r.stdout.strip(), "", event)
        self.assertFalse((home / ".mnm" / "session.json").exists())
        self.assertFalse((home / ".mnm" / "guard.json").exists())


class TestSessionHooks(ProjectTestCase):
    def test_the_swarms_own_agents_and_passed_on_messages_are_not_the_user(self):
        self.set_models(["codex:gpt-test"])
        fresh = self.root / "swarm-copy"
        fresh.mkdir()
        brief = "[MnM swarm] You are the Referee. Scripts go in mnm-proof/."
        for text in (brief, "[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.] mnm is done"):
            r = self.py(GUARD, "prompt", stdin=json.dumps({"cwd": str(fresh), "session_id": "a", "prompt": text}))
            self.assertEqual(r.stdout.strip(), "", text)
        self.assertFalse((self.cfg.parent / "pending").exists())
        # In a project with records too: no rules, nothing kept as the user's words, and it may end its turn.
        self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "the loop is slow")
        self.assertEqual(self.hook("prompt", sid="swarm1", prompt=brief), {})
        self.assertEqual(self.hook("stop", sid="swarm1"), {})
        prompts = self.state / "prompts.jsonl"
        self.assertNotIn("Referee", prompts.read_text(encoding="utf-8") if prompts.exists() else "")

    def test_session_start_and_first_prompt_load_the_resume_packet(self):
        self.set_models(["codex:gpt-test"])
        self.mem("add", "--kind", "state", "--text", "Halfway through the port", "--next", "port the tokenizer")
        for host in ("claude", "codex", "gemini"):
            out = self.hook("session", host=host, source="compact")
            self.assertEqual(out.get("hookEventName", "SessionStart"), "SessionStart")
            self.assertIn("port the tokenizer", out["additionalContext"])
            self.assertLess(len(out["additionalContext"]), 10_000, "hosts cut longer hook output")
        self.assertNotIn("port the tokenizer", self.hook("prompt", prompt="go on")["additionalContext"], "already loaded by the session hook")
        self.assertIn("port the tokenizer", self.hook("prompt", sid="s2", prompt="go on")["additionalContext"], "a host without that hook")
        hooks = json.loads((REPO_ROOT / "hooks" / "hooks.json").read_text(encoding="utf-8"))["hooks"]
        self.assertIn("guard session", hooks["SessionStart"][0]["hooks"][0]["command"])
        self.assertNotIn("matcher", hooks["SessionStart"][0], "startup, resume, clear and compact all load it")

    def test_the_first_request_becomes_the_goal_in_the_users_words(self):
        self.set_models(["codex:gpt-test"])
        fresh = self.root / "fresh"
        fresh.mkdir()
        self.py(GUARD, "prompt", stdin=json.dumps({"cwd": str(fresh), "session_id": "h", "prompt": "use mnm, the importer is too slow, our nightly job dies"}))
        self.assertFalse((fresh / ".mnm").exists())
        code = ("import sys; sys.path.insert(0, sys.argv[1]); import mcp_server; s = mcp_server.Server(); "
                "print(s.t_start({'goal': 'Make the importer faster than the nightly window', 'mode': 'investigate'}))")
        r = subprocess.run([sys.executable, "-c", code, str(SCRIPTS_DIR)], capture_output=True, text=True, cwd=str(fresh),
                           env=dict(self.env, MNM_PROJECT_DIR=str(fresh)), stdin=subprocess.DEVNULL)
        self.assertIn('The user\'s words: "use mnm, the importer is too slow, our nightly job dies"', r.stdout, r.stderr[-800:])


class TestQuietWhereNoResearchIsDone(ProjectTestCase):
    def setUp(self):
        super().setUp()
        self.set_models(["codex:gpt-test"])
        self.fresh = self.root / "elsewhere"
        self.fresh.mkdir()

    def prompt(self, cwd, text, sid="a"):
        return self.py(GUARD, "prompt", stdin=json.dumps({"cwd": str(cwd), "session_id": sid, "prompt": text})).stdout.strip()

    def test_talk_about_mnm_gets_no_rules(self):
        for i, text in enumerate(("fix the mnm panel", "improve MnM", "what is mnm", "ask mnm whether we need a cache", "start the MnM swarm",
                                  "look at D:/code/mnm/bin", "npx github:8bitgfx/mnm doctor", "MnM's hook is too long")):
            self.assertEqual(self.prompt(self.fresh, text, f"s{i}"), "", text)

    def test_a_request_for_research_gets_a_few_lines(self):
        for i, text in enumerate(("use mnm for this", "/mnm prove that x is even", "use mnm, update the benchmark", "with mnm, fix the slow parser",
                                  "Make No Mistake: is this proof right?")):
            said = self.prompt(self.fresh, text, f"s{i}")
            self.assertIn("mnm_start", said, text)
            self.assertLess(len(said), 600, text)

    def test_in_mnms_own_repository_only_the_chat_that_started_research_is_held(self):
        for f in ("skills/mnm/scripts/guard.py", "bin/mnm.mjs"):
            (self.proj / f).parent.mkdir(parents=True, exist_ok=True)
            (self.proj / f).write_text("", encoding="utf-8")
        self.mem("add", "--kind", "discovery", "--who", "builder", "--text", "the loop is slow")
        self.assertEqual(self.prompt(self.proj, "go on with mnm"), "")
        self.assertEqual(self.prompt(self.proj / "bin", "go on with mnm"), "")
        self.assertEqual(self.guard("stop", last_assistant_message="done").strip(), "")
        (self.state / "session.json").write_text(json.dumps({"mnm": {"s1": "s_00000000"}}), encoding="utf-8")
        self.assertIn("block", self.guard("stop", last_assistant_message="done"))

    def test_chats_that_start_together_all_stay_registered(self):
        procs = []
        for i in range(12):
            p = subprocess.Popen([sys.executable, str(GUARD), "prompt"], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, env=self.env, cwd=str(self.proj), text=True)
            p.stdin.write(json.dumps({"cwd": str(self.proj), "session_id": f"chat{i}", "prompt": "hello"}))
            p.stdin.close()
            procs.append(p)
        self.assertEqual([p.wait() for p in procs], [0] * 12)
        self.assertEqual(len(json.loads((self.state / "session.json").read_text(encoding="utf-8"))["sessions"]), 12)
