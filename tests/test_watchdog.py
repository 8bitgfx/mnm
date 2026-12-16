"""watchdog.py: alarms during a run, stages the user approves, side jobs; and the honesty checks added with it."""
import csv
import json
import os
import subprocess
import sys
import time
import unittest
from unittest import mock

from helpers import AUDIT, CHECKS, LEDGER, WATCHDOG, ProjectTestCase, read_jsonl, run_json, run_py

import asks
import chat_server
import jsonl
import sessions
import watchdog
from watchdog import Plateau, SpikeGuard, Watch, decide

NAN = float("nan")


def kinds(**kw):
    return [a.kind for a in decide(**kw)]


class TestDecide(unittest.TestCase):
    def test_budget(self):
        self.assertEqual(kinds(cap=10, spent=5, next_spend=1), [])
        self.assertEqual(kinds(cap=10, spent=10), ["budget"])
        self.assertEqual(kinds(cap=10, spent=9.5, next_spend=0.5), ["budget_next"])
        self.assertEqual(kinds(cap=10, spent=None, blind=2), [])
        self.assertEqual(kinds(cap=10, spent=None, blind=3), ["blind"])
        self.assertEqual(kinds(spent=None, blind=9), [])  # no cap, nothing to guard

    def test_fatal_death_and_finish(self):
        self.assertEqual(kinds(fatal="x"), ["fatal"])
        self.assertEqual(kinds(alive=False), ["died"])
        self.assertEqual(kinds(alive=False, done=True), ["done"])
        self.assertEqual(kinds(alive=False, knows_done=False), ["ended"])
        self.assertEqual(kinds(alive=None), [])  # no process to look at is not a death

    def test_hang_warns_but_is_no_reason_to_stop(self):
        self.assertEqual(kinds(alive=True, idle_s=899, hang_s=900), [])
        alarm, = decide(alive=True, idle_s=900, hang_s=900)
        self.assertEqual((alarm.kind, alarm.stop), ("hang", False))
        self.assertEqual(kinds(alive=True, idle_s=9e9, hang_s=0), [])


class TestSpikeGuard(unittest.TestCase):
    def test_it_rolls_back_itself_once_then_is_fatal(self):
        calls = []
        g = SpikeGuard(lambda: calls.append(1))
        self.assertEqual(g.check(NAN), "rollback")
        self.assertEqual(calls, [1])
        self.assertEqual(g.check(NAN), "fatal")
        self.assertEqual(calls, [1])

    def test_the_caller_must_say_how_to_roll_back(self):
        with self.assertRaises(TypeError):
            SpikeGuard()
        with self.assertRaises(TypeError):
            SpikeGuard("later")
        self.assertEqual(SpikeGuard(None).check(NAN), "fatal")

    def test_a_long_spike_counts_and_a_short_one_does_not(self):
        g = SpikeGuard(None)
        self.assertEqual({g.check(1.0) for _ in range(100)}, {None})
        self.assertEqual({g.check(2.1) for _ in range(199)}, {None})
        g.check(1.0)
        self.assertEqual([g.check(2.1) for _ in range(200)], [None] * 199 + ["fatal"])

    def test_negative_losses(self):
        g = SpikeGuard(None, patience=3)
        self.assertEqual({g.check(-5.0 + i % 2) for i in range(300)}, {None})
        self.assertEqual([g.check(1.0) for _ in range(3)][-1], "fatal")

    def test_loading_the_checkpoint_does_not_forget_the_rollback(self):
        g = SpikeGuard(lambda: None)
        before = g.state()
        g.check(NAN)
        g.load(before)
        self.assertEqual(g.check(NAN), "fatal")


class TestPlateau(unittest.TestCase):
    def last(self, values, goal="min", **kw):
        p = Plateau(window=3, goal=goal, **kw)
        return [p.add(i, v) for i, v in enumerate(values)][-1]

    def test_directions(self):
        self.assertFalse(self.last([10, 9, 8, 7, 6]))
        self.assertTrue(self.last([10, 10, 9.99, 9.98, 9.97]))
        self.assertFalse(self.last([1, 2, 3, 4, 5], "max"))
        self.assertTrue(self.last([5, 5, 4, 3, 2], "max"))
        self.assertFalse(self.last([10, 10, 10]))  # less than a window of history
        self.assertFalse(self.last([10] * 5, start=99))

    def test_negative_and_zero(self):
        self.assertFalse(self.last([-10, -10, -10.1, -10.2, -11]))
        self.assertTrue(self.last([-10, -10, -10, -10, -10.01]))
        self.assertTrue(self.last([0, 0, 0, 0, 0]))
        self.assertFalse(self.last([0, 0, 0, 0, -0.5]))

    def test_one_bad_reading_is_no_plateau_and_going_back_starts_over(self):
        self.assertFalse(self.last([10, 8, 6, 4, 9]))
        p = Plateau(window=2)
        self.assertEqual([p.add(s, 5.0) for s in (1, 2, 3)], [False, False, True])
        self.assertFalse(p.add(1, 5.0))
        self.assertFalse(p.add(2, NAN))


class WatchCase(ProjectTestCase):
    """A run that exists only as a log file, with a clock we move by hand."""

    def setUp(self):
        super().setUp()
        self.log = self.proj / "train.log"
        self.log.write_text("", encoding="utf-8")
        self.now, self.alive, self.ran = 1000.0, True, []
        self.usage, self.stop = (0, "0"), (0, "")
        quiet = mock.patch("builtins.print")
        quiet.start()
        self.addCleanup(quiet.stop)

    def command(self, cmd, timeout, keep_errors=False):
        self.ran.append(cmd)
        return self.usage if cmd == "usage" else self.stop

    def watch(self, *args):
        a = watchdog.parse(["watch", "--log", str(self.log), "--dir", str(self.state), *args])
        return Watch(a, clock=lambda: self.now, sleep=lambda s: None, alive=lambda pid: self.alive, command=self.command)

    def write(self, *lines):
        with open(self.log, "a", encoding="utf-8") as f:
            f.write("".join(ln + "\n" for ln in lines))

    def posted(self):
        f = self.state / "messages.jsonl"
        return [m["text"] for m in read_jsonl(f)] if f.exists() else []


class TestWatch(WatchCase):
    def test_it_only_warns_and_says_each_thing_once(self):
        w = self.watch("--pid", "1", "--done", "ALL DONE")
        self.write("step 1", "FATAL: disk full")
        self.assertIsNone(w.poll())
        self.write("FATAL: disk full")
        self.assertIsNone(w.poll())
        self.assertEqual(len(self.posted()), 1)
        self.assertIn("disk full", self.posted()[0])
        self.assertEqual(self.ran, [])
        msg = read_jsonl(self.state / "messages.jsonl")[0]
        self.assertEqual((msg["who"], msg["provenance"]), ("watchdog", "deterministic_watchdog"))

    def test_finish_and_death(self):
        self.write("ALL DONE")
        self.assertEqual(self.watch("--done", "ALL DONE").poll(), watchdog.FINISHED)
        self.alive = False
        self.assertEqual(self.watch("--pid", "1", "--done", "never said").poll(), watchdog.NEEDS_YOU)
        self.assertEqual(self.watch("--pid", "1", "--fresh").poll(), watchdog.FINISHED)

    def test_a_last_line_without_a_line_end_counts(self):
        self.log.write_text("step\nALL DONE", encoding="utf-8")
        self.alive = False
        self.assertEqual(self.watch("--pid", "1", "--done", "ALL DONE").poll(), watchdog.FINISHED)

    def test_hang_is_raised_again_after_it_cleared(self):
        w = self.watch("--pid", "1")
        for _ in range(2):
            self.write("step")
            w.poll()
            self.now += 16 * 60
            w.poll()
            w.poll()
        self.assertEqual(sum("not moved" in t for t in self.posted()), 2)

    def test_hours_are_the_default_budget_and_survive_a_restart(self):
        self.assertIsNone(self.watch("--budget", "2").poll())
        self.now += 1.99 * 3600
        w = self.watch("--budget", "2", "--exit-on-alarm")
        self.assertEqual(w.poll(), watchdog.NEEDS_YOU)
        self.assertIn("before the next look: 1.99 of 2 hours", self.posted()[0])
        self.assertIsNone(self.watch("--budget", "2", "--exit-on-alarm").poll())  # already told
        self.assertIsNone(self.watch("--budget", "2", "--fresh").poll())
        self.assertEqual(len(self.posted()), 1)

    def test_a_new_log_is_a_new_run(self):
        self.write("a long first log", "FATAL: one")
        self.watch().poll()
        self.log.write_text("FATAL: 2\n", encoding="utf-8")
        self.watch().poll()
        self.assertEqual(len(self.posted()), 2)

    def test_a_balance_counts_down_and_a_top_up_hides_nothing(self):
        w = self.watch("--budget", "50", "--usage-cmd", "usage", "--usage-is", "left", "--every", "1")
        spent = []
        for left in ("100", "$80", "1,080", "1070"):
            self.usage = (0, left)
            spent.append(w.budget.poll())
        self.assertEqual(spent, [0, 20, 20, 30])

    def test_unreadable_usage_alarms_after_three(self):
        w = self.watch("--budget", "5", "--usage-cmd", "usage")
        for self.usage in ((1, "3"), (0, "login first"), (None, "no answer")):
            self.assertEqual(self.posted(), [])
            w.poll()
        self.assertIn("could not be read 3 times", self.posted()[0])

    def test_predicted_spend_follows_the_measured_rate(self):
        w = self.watch("--budget", "10", "--usage-cmd", "usage", "--every", "60")
        for used in ("0", "4"):
            self.usage = (0, used)
            w.poll()
            self.now += 60
        self.assertEqual(self.posted(), [])
        self.usage = (0, "8")
        w.poll()
        self.assertIn("before the next look: 8 of 10, about 4 more", self.posted()[0])

    def test_spike_and_plateau_from_the_log(self):
        w = self.watch("--metric", "loss", "--spike-patience", "3", "--plateau", "2", "--plateau-on", "val_loss")
        self.write(*['{"loss": 1.0}'] * 3, *["loss=2.5 val_loss=0.5"] * 3)
        w.poll()
        self.assertEqual(len(self.posted()), 2)
        self.assertIn("`loss` is far off", self.posted()[0])
        self.assertIn("`val_loss` improved by less than 1%", self.posted()[1])

    def test_nan_stops_a_run_that_has_a_stop_command(self):
        w = self.watch("--metric", "loss", "--stop-cmd", "stop")
        self.write("step 4 loss: nan")
        self.assertEqual(w.poll(), watchdog.STOPPED)
        self.assertEqual(self.ran, ["stop"])

    def test_a_metric_that_is_never_found_is_an_alarm(self):
        w = self.watch("--metric", "los")
        self.write(*["loss=1"] * 200)
        w.poll()
        self.assertIn("no value for `los`", self.posted()[0])

    def test_hang_stops_only_when_asked(self):
        for extra, code in (((), None), (("--stop-on", "hang"), watchdog.STOPPED)):
            w = self.watch("--stop-cmd", "stop", "--fresh", *extra)
            self.now += 3600
            self.assertEqual(w.poll(), code)

    def test_a_failing_stop_is_loud_and_tried_again(self):
        w = self.watch("--pid", "1", "--stop-cmd", "stop")
        self.write("FATAL")
        self.stop = (1, "no such job")
        self.assertIsNone(w.poll())
        self.assertIn("THE STOP COMMAND FAILED (exit 1): `no such job`", self.posted()[-1])
        self.stop = (0, "")
        self.assertIsNone(w.poll())  # it ran, but the process is still there
        self.alive = False
        self.assertEqual(w.poll(), watchdog.STOPPED)
        self.assertEqual(self.ran, ["stop", "stop"])

    def test_a_finished_run_can_shut_the_machine_down(self):
        self.write("ALL DONE")
        self.assertEqual(self.watch("--done", "ALL DONE", "--stop-cmd", "stop").poll(), watchdog.FINISHED)
        self.assertEqual(self.ran, [])
        self.assertEqual(self.watch("--done", "ALL DONE", "--stop-cmd", "stop", "--stop-on", "done").poll(), watchdog.FINISHED)
        self.assertEqual(self.ran, ["stop"])

    def test_a_broken_panel_does_not_stop_it_and_the_alarm_arrives_later(self):
        w = self.watch()
        self.write("FATAL")
        with mock.patch.object(jsonl, "append", side_effect=TimeoutError("locked")):
            self.assertIsNone(w.poll())
        self.assertEqual(self.posted(), [])
        w.poll()
        self.assertEqual(len(self.posted()), 1)

    def test_any_failure_inside_a_look_keeps_it_going(self):
        w = self.watch("--done", "ALL DONE")
        self.write("ALL DONE")
        real = w.budget.poll
        w.budget.poll = mock.Mock(side_effect=[RuntimeError("boom"), RuntimeError("boom"), None])
        w.sleep = lambda s: self.write("ALL DONE")
        self.assertEqual(w.loop(), watchdog.FINISHED)
        self.assertEqual(sum("boom" in t for t in self.posted()), 1)
        self.assertIsNone(real())


class TestReading(WatchCase):
    def test_metric_forms(self):
        key = watchdog.metric_reader("loss")
        for line, want in (('{"step": 1, "loss": 0.5}', 0.5), ("step 1 loss=1e-3, lr=2", 0.001), ("Loss: -.5", -0.5),
                           ("{'loss': 0.25}", 0.25), ("val_loss=3", None), ("loss is high", None)):
            self.assertEqual(key(line), want, line)
        self.assertEqual(watchdog.metric_reader(r"acc (\d+)%")("acc 91% of"), 91)
        with self.assertRaises(SystemExit), mock.patch("sys.stderr"):
            watchdog.parse(["watch", "--log", "x", "--metric", "(broken"])

    def test_log_partial_lines_rewrites_and_utf16(self):
        t = watchdog.LogTail(self.log)
        self.log.write_bytes(b"a\r50%\r\nlo")
        self.assertEqual(list(t.lines()), ["a", "50%"])
        with open(self.log, "ab") as f:
            f.write(b"ss=1\n")
        self.assertEqual(list(t.lines()), ["loss=1"])
        self.log.write_bytes(b"new\n")
        self.assertEqual(list(t.lines()), ["new"])
        self.log.write_bytes("FATAL: x\r\nlonger\r\n".encode("utf-16"))
        self.assertTrue(list(watchdog.LogTail(self.log).lines())[0].endswith("FATAL: x"))
        self.assertEqual(list(watchdog.LogTail(self.proj / "none.log").lines()), [])

    def test_real_processes_and_commands(self):
        self.assertTrue(watchdog.process_alive(os.getpid()))
        p = subprocess.Popen([sys.executable, "-c", ""], **watchdog.NO_WINDOW)
        p.wait()
        self.assertFalse(watchdog.process_alive(p.pid))
        self.assertEqual(watchdog.run_command("echo 7", 20), (0, "7"))
        began = time.time()
        code, why = watchdog.run_command(f'"{sys.executable}" -c "import time; time.sleep(30)"', 0.3)
        self.assertEqual((code, why), (None, "no answer after 0.3s"))
        self.assertLess(time.time() - began, 10)

    def test_the_command_line(self):
        self.write("ALL DONE")
        r = self.py(WATCHDOG, "watch", "--log", "train.log", "--done", "ALL DONE")
        self.assertIn("the run finished", r.stdout)
        self.assertIn("the run finished", self.posted()[0])


class TestStages(ProjectTestCase):
    def stage(self, *args):
        with mock.patch("builtins.print"):
            return watchdog.cmd_stage(watchdog.parse(["stage", "--dir", str(self.state), *args]))

    def asked(self):
        return sorted(asks.load(self.state).values(), key=lambda a: a["created"])

    def test_only_the_users_yes_opens_a_stage(self):
        self.stage("--declare", "tiny,full")
        self.assertEqual(self.stage("--next", "ful"), 2)
        self.assertEqual(self.stage("--next", "full", "--why", "8 hours"), 3)
        self.assertEqual(self.stage("--next", "full"), 3)
        ask, = self.asked()  # asked once, however often the agent looks
        self.assertIn("8 hours", ask["question"])
        self.assertIsNone(watchdog.current_stage(self.state, "main"))
        asks.answer(self.state, ask["id"], "Yes")
        self.assertEqual(self.stage("--next", "full"), 0)
        self.assertEqual(watchdog.current_stage(self.state, "main"), "full")
        self.assertEqual(self.stage("--next", "full", "--run", "other"), 3)
        self.stage("--finish")
        self.assertIsNone(watchdog.current_stage(self.state, "main"))
        time.sleep(0.02)  # the clock on Windows ticks every 16 ms
        self.stage("--declare", "tiny,full")  # a new run: the old yes no longer counts
        self.assertEqual(self.stage("--next", "full"), 3)

    def test_a_no_stays_a_no_until_asked_again(self):
        self.stage("--next", "full")
        asks.answer(self.state, self.asked()[0]["id"], "No", "too expensive")
        self.assertEqual(self.stage("--next", "full"), 4)
        self.assertEqual(len(self.asked()), 1)
        time.sleep(0.02)
        self.assertEqual(self.stage("--next", "full", "--again"), 3)

    def test_a_yes_to_another_question_is_no_approval(self):
        a = asks.create(self.state, "confirm", "Is this chart nice?", name="stage:main/full")
        asks.answer(self.state, a["id"], "Yes")
        time.sleep(0.02)
        self.assertEqual(self.stage("--next", "full"), 3)

    def test_the_question_reaches_the_chat_the_user_is_looking_at(self):
        # Regression: a question carried no session, so the panel had a message for it but no buttons to answer.
        sid = sessions.start(self.state, "goal")["id"]
        env = {k: v for k, v in self.env.items() if k != "MNM_SESSION"}
        r = self.py(WATCHDOG, "stage", "--next", "full", env=env, check=False)
        self.assertEqual(r.returncode, 3, r.stderr)
        shown = chat_server.read_state(self.state, None)
        self.assertEqual(shown["session"], sid)
        self.assertEqual([m["ask"] for m in shown["messages"]], list(shown["asks"]))
        self.assertEqual(len(shown["asks"]), 1)


class TestSideJobs(ProjectTestCase):
    SLEEP = [sys.executable, "-c", "import time; time.sleep(30)"]

    def side(self, cmd, *stages):
        left = list(stages)
        with mock.patch("builtins.print"):
            return watchdog.run_side(cmd, ["full"], lambda: {left.pop(0) if len(left) > 1 else left[0]}, 0.05)

    def test_it_gives_way_when_the_stage_starts(self):
        began = time.time()
        self.assertEqual(self.side(self.SLEEP, None, "tiny", "full"), watchdog.STOPPED)
        self.assertLess(time.time() - began, 10)
        self.assertEqual(self.side(["no such program"], "full"), watchdog.STOPPED)  # never started

    def test_it_returns_its_own_exit_code(self):
        self.assertEqual(self.side([sys.executable, "-c", "raise SystemExit(7)"], "tiny"), 7)

    def test_command_line_reads_the_stage_file_and_the_log(self):
        run = ("side", "--avoid", "full", "--log", "main.log", "--", sys.executable, "-c", "print('ran')")
        self.assertIn("ran", self.py(WATCHDOG, *run).stdout)
        (self.proj / "main.log").write_text("stage=tiny\nstage=full\n", encoding="utf-8")
        self.assertEqual(self.py(WATCHDOG, *run, check=False).returncode, 3)
        (self.proj / "main.log").write_text("stage=tiny\n", encoding="utf-8")
        watchdog.note_stage(self.state, "main", stage="full")
        self.assertEqual(self.py(WATCHDOG, *run, check=False).returncode, 3)


class TestHonestyChecks(ProjectTestCase):
    def deltas(self, rows):
        f = self.proj / "d.csv"
        with open(f, "w", newline="", encoding="utf-8") as fh:
            csv.writer(fh).writerows([["who", "delta"], *rows])
        return str(f)

    def cluster(self, rows, *extra):
        return run_json(CHECKS, "cluster-ci", "--data", self.deltas(rows), "--value", "delta", "--group", "who", "--boot", "1000", *extra)

    def test_cluster_ci_counts_groups_not_items(self):
        # 12 people, 50 identical items each, 7 up and 5 down: 600 "independent" items would call this a sure win.
        rows = [[f"p{p}", 1.0 if p < 7 else -1.0] for p in range(12) for _ in range(50)]
        out = self.cluster(rows)
        self.assertEqual((out["n_items"], out["n_groups"], out["verdict"]), (600, 12, "NOT_SIGNIFICANT"))
        self.assertLess(out["ci95"][0], 0)
        each = self.cluster([[i, v] for i, (_, v) in enumerate(rows)])
        self.assertEqual(each["verdict"], "SIGNIFICANT_WIN")

    def test_cluster_ci_direction_few_groups_and_missing_values(self):
        rows = [[f"p{p}", 1 + p / 100] for p in range(12)]
        self.assertEqual(self.cluster(rows, "--goal", "min")["verdict"], "SIGNIFICANT_LOSS")
        self.assertEqual(self.cluster(rows[:9] * 20)["verdict"], "INCONCLUSIVE")
        self.assertEqual(self.cluster(rows + [["p1", "nan"], ["", 3]])["n_dropped"], 2)

    def test_tuned_on_blocks_a_champion(self):
        log, tsv = str(self.state / "audits.jsonl"), str(self.proj / "e.tsv")
        (self.proj / "tuned.txt").write_text("a\nb\nc\n", encoding="utf-8")
        (self.proj / "eval.txt").write_text("c \nd\n", encoding="utf-8")
        args = ("tuned-on", "--tuned", str(self.proj / "tuned.txt"), "--eval", str(self.proj / "eval.txt"), "--audit-log", log)
        out = run_json(AUDIT, *args)
        self.assertEqual((out["verdict"], out["examples"]), ("KILL", ["c"]))
        run_py(LEDGER, "init", "--file", tsv, "--metric", "m", "--goal", "max", "--audit-log", log)
        win = ("--file", tsv, "--scale", "mid", "--wall-s", "1", "--hypothesis", "h")
        run_py(LEDGER, "log", "--exp", "e1", "--metric-val", "1", *win)
        self.assertIn("AUDIT_KILL_PRESENT(tuning_overlap)", run_py(LEDGER, "log", "--exp", "e2", "--metric-val", "2", *win).stdout)
        (self.proj / "eval.txt").write_text("d\ne\n", encoding="utf-8")
        self.assertEqual(run_json(AUDIT, *args)["verdict"], "PASS")
        self.assertIn("[BASELINE]", run_py(LEDGER, "log", "--exp", "e3", "--metric-val", "3", *win).stdout, "e1 was tuned on its test, so it sets no bar")
        self.assertIn("[KEEP]", run_py(LEDGER, "log", "--exp", "e4", "--metric-val", "4", *win).stdout)

    def test_tuned_on_csv_needs_its_id_column(self):
        for name in ("t", "e"):
            (self.proj / f"{name}.csv").write_text(f"id,x\n{name}1,5\n", encoding="utf-8")
        args = ("tuned-on", "--tuned", str(self.proj / "t.csv"), "--eval", str(self.proj / "e.csv"))
        self.assertEqual(run_py(AUDIT, *args, check=False).returncode, 1)
        self.assertEqual(run_json(AUDIT, *args, "--field", "id")["verdict"], "PASS")

    def test_a_win_people_look_at_needs_the_worst_cases(self):
        tsv, sheet = str(self.proj / "e.tsv"), self.proj / "worst.png"
        run_py(LEDGER, "init", "--file", tsv, "--metric", "m", "--goal", "max", "--looked-at")
        win = ("--file", tsv, "--scale", "mid", "--wall-s", "1", "--hypothesis", "h")
        self.assertIn("[BASELINE]", run_py(LEDGER, "log", "--exp", "e1", "--metric-val", "1", *win).stdout)
        for extra in ((), ("--worst-look", str(sheet))):  # not given, or not there
            out = run_py(LEDGER, "log", "--exp", "e2", "--metric-val", "2", *win, *extra).stdout
            self.assertIn("[PROVISIONAL]", out)
            self.assertIn("NO_WORST_LOOK", out)
        sheet.write_bytes(b"png")
        self.assertIn("[KEEP]", run_py(LEDGER, "log", "--exp", "e3", "--metric-val", "2", *win, "--worst-look", str(sheet)).stdout)
        self.assertIn("worst=", (self.proj / "e.tsv").read_text(encoding="utf-8"))
        self.assertTrue(json.loads((self.proj / "e.tsv.meta.json").read_text(encoding="utf-8"))["looked_at"])


if __name__ == "__main__":
    unittest.main()
