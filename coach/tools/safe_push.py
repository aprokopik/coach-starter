"""Push to main only what passes the tests (6.165.0; the athlete picked "Only when I must act", Nov 21, 2026).

Why: scheduled runs pushed straight to main and the tests ran only afterwards. On Nov 17 a Stage tap commit turned main
red for 13 hours; on Nov 18 a check-in commit added a file with no writer and did the same; threads pushed branches
before testing (6 failed runs in a week). Each failure emailed the athlete. This is the one door for a push:

  1. fetch and rebase onto the target branch;
  2. when the commits change any system file or add a new file, run the suite once (coach/tests/live_guard.py,
     about 40 s); data-only changes to existing files skip it, as CI does;
  3. when the commits change a page file (coach/dashboard *.js, *.css, *.html), run the page checks too (6.174.0):
     a page built with --lvx gets savesweep.js (every tap saves; a refused tap shows the red Not saved chip),
     lvdismiss.js and lvseen.js; the plain build gets livedata.js. About 3 minutes. Red stops the push like the suite.
     Why: savesweep sat red on main from at least Nov 23, 2026 (the trail switch showed no chip) and nothing ran it.
     No node or no harness packages here: it prints SKIPPED with the reason and does not block;
  3b. when the commits change coach/week.json, every session row keeps its Min, Plan and Max More info texts
     (key_check.size_text_problems, 6.184.1); missing ones stop the push like a red test;
  3c. a thread's branch (--to a branch, or --check) also runs the live data checks (coach/tests/live) on HEAD and on
     origin/main; a live check that passes on main and fails on HEAD stops the push like a red test (6.208.1). Why:
     PR 406 added a 23 character lift name; CI runs the live checks without blocking and this script did not run them,
     so test_lift_names went red on main after the merge. Checks already red on main are not counted against the branch.
     Scheduled pushes to main skip it: a live check names a data file to fix and never holds a data commit;
  4. green: push (3 tries, rebasing between them). Red: push to a hold/<UTC time> branch instead, print HELD and exit 2.
     A held push never reaches main and is never a message to the athlete: the nightly fixer (TASK-PROMPT-loop.md step 2)
     finds hold/ branches, fixes the cause and merges it, the same as any red test.

    python3 coach/tools/safe_push.py                 # push HEAD to main (scheduled runs)
    python3 coach/tools/safe_push.py --to my-branch  # a thread's branch: tests first, then push; red stops (exit 1)
    python3 coach/tools/safe_push.py --check         # tests only, as a pre-push check; exit 1 when red

Exit codes: 0 pushed (or check passed), 1 failed (push or tests on a branch), 2 held (main target, tests red).
"""
import argparse
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "coach", "tests"))
import frozen  # noqa: E402


def git(*args, check=True):
    return subprocess.run(["git", *args], cwd=ROOT, check=check, capture_output=True, text=True)


def changed(base):
    """[(status, path)] of what HEAD changes against base (A added, M modified, D deleted, R renamed)."""
    out = git("diff", "--name-status", "--no-renames", f"{base}...HEAD", check=False).stdout
    rows = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 2:
            rows.append((parts[0][:1], parts[-1]))
    return rows


def needs_tests(rows):
    """True when a change can turn the unit tests red: a system file, or a new file (a writer must be listed for it)."""
    return any(st == "A" or not frozen.is_live(p) for st, p in rows)


PLAN_FILES = ("coach/plan.json", "coach/week.json", "coach/CURRENT-STATE.md", "coach/block_briefs.json",
              "coach/today.json")


def key_check_lines(root):
    """The problem lines key_check.py prints for the checkout at root ([] when it says ok)."""
    r = subprocess.run([sys.executable, os.path.join("coach", "tools", "key_check.py")], cwd=root,
                       capture_output=True, text=True)
    out = [l for l in (r.stdout or "").splitlines() if l.strip() and l.strip() != "ok"]
    if r.returncode != 0 and not out:
        out = ["key_check.py crashed: " + ((r.stderr or "").strip().splitlines() or ["no output"])[-1]]
    return out


def new_problems(head, base):
    """Lines key_check reports at HEAD that it did not report on the base branch."""
    seen = set(base)
    return [l for l in head if l not in seen]


def plan_text_problems(rows, base="origin/main"):
    """6.190.3: a push that changes a plan file runs the full key_check (plan, week, history sweep, lighter week
    reasons, More info texts) and stops on problems the push adds. Dec 3, 2026: the Dec 2 Rothrock plan edit went
    straight to main with a lighter week missing its reason and a History line missing its sweep; only the nightly
    fixer found it (the athlete: "Fix dont log"). Problems already on main never block, so a scheduled run is not held for
    someone else's breakage; the nightly fixer still reports those. Replaces the week.json-only More info check
    (6.184.1), which is part of key_check."""
    if not any(p in PLAN_FILES and st != "D" for st, p in rows):
        return []
    head = key_check_lines(ROOT)
    if not head:
        return []
    tmp = tempfile.mkdtemp(prefix="keycheck-base-")
    wt = os.path.join(tmp, "base")
    if git("worktree", "add", "-q", "--detach", wt, base, check=False).returncode != 0:
        return head  # no base to compare with: every problem counts
    try:
        before = key_check_lines(wt)
    finally:
        git("worktree", "remove", "--force", wt, check=False)
    return new_problems(head, before)


def run_tests():
    r = subprocess.run([sys.executable, os.path.join("coach", "tests", "live_guard.py")], cwd=ROOT,
                       capture_output=True, text=True)
    tail = (r.stdout + r.stderr).strip().splitlines()[-15:]
    return r.returncode == 0, "\n".join(tail)


def live_failures(root):
    """What the live data checks report in a checkout at root: {(test id, detail line)}. A test already red on main
    can go red for a new reason (a second long lift name), so lines are compared, not only test ids."""
    r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", os.path.join("coach", "tests", "live")],
                       cwd=root, capture_output=True, text=True)
    out = set()
    for block in (r.stdout + r.stderr).split("=" * 70)[1:]:
        lines = block.strip().splitlines()
        m = re.match(r"(?:FAIL|ERROR): (\S+ \([^)]*\))", lines[0]) if lines else None
        if not m:
            continue
        for ln in lines[1:]:
            t = ln.strip()
            if t and not t.startswith(("File ", "Traceback", "---", "Ran ", "FAILED", "OK")) and set(t) != {"^"}:
                out.add((m.group(1), t))
    return out


def new_live_failures(base="origin/main"):
    """Live check reports on HEAD that base does not have (3c), as 'test id: detail' lines."""
    head = live_failures(ROOT)
    if not head:
        return []
    tmp = tempfile.mkdtemp(prefix="livebase-")
    if git("worktree", "add", "-q", "--detach", tmp, base, check=False).returncode != 0:
        before = set()  # no base to compare with: every red counts
    else:
        try:
            before = live_failures(tmp)
        finally:
            git("worktree", "remove", "--force", tmp, check=False)
    return sorted(f"{t}: {d}" for t, d in head - before)


HARNESS = os.path.join(ROOT, "coach", "dashboard", "harness")
PAGE_CHECKS = (("plain", "splittoday.js"), ("lvx", "savesweep.js"), ("lvx", "lvdismiss.js"), ("lvx", "lvseen.js"), ("plain", "livedata.js"), ("plain", "onerow.js"), ("plain", "sizeinfo.js"), ("plain", "racetap.js"), ("plain", "xkind.js"), ("plain", "togtap.js"), ("plain", "switchhold.js"), ("plain", "readyword.js"), ("plain", "bandsteps.js"), ("plain", "panelstd.js"), ("plain", "tabs3.js"), ("plain", "rttap.js"), ("plain", "swflash.js"), ("plain", "doneempty.js"), ("plain", "retrycard.js"), ("plain", "resttimer.js"), ("plain", "ratetap.js"), ("plain", "qcpartial.js"), ("plain", "pickshow.js"), ("plain", "pacefit.js"), ("plain", "onepanel.js"), ("plain", "goalbox.js"), ("plain", "crashguard.js"), ("lvdown", "skdelta.js"), ("plain", "readypage.js"), ("lvdown", "skilltap.js"))


def page_files(rows):
    """True when a change touches a page file (the harness itself is not a page file)."""
    return any(p.startswith("coach/dashboard/") and not p.startswith("coach/dashboard/harness/")
               and p.endswith((".js", ".css", ".html")) and st != "D" for st, p in rows)


def run_page_checks():
    """(ok, text). ok is None when the checks cannot run here (no node or no harness packages)."""
    def sh(*cmd, cwd=HARNESS, timeout=600):
        try:
            return subprocess.run(list(cmd), cwd=cwd, capture_output=True, text=True, timeout=timeout)
        except (OSError, subprocess.TimeoutExpired) as e:
            return subprocess.CompletedProcess(cmd, 1, "", str(e))
    if sh("node", "--version").returncode != 0:
        return None, "no node here"
    if not os.path.isdir(os.path.join(HARNESS, "node_modules", "d3")) and sh("npm", "install", "--no-save", "d3@7").returncode != 0:
        return None, "the harness packages (d3) could not be installed"
    tmp = tempfile.mkdtemp(prefix="pagecheck-")
    pages = {}
    for kind, extra in (("lvx", ["--lvx"]), ("plain", []), ("lvdown", ["--variant", "lvdown"])):
        out = os.path.join(tmp, kind + ".html")
        r = sh(sys.executable, "build.py", "--host", "live", "--packed", *extra, "--out", out)
        if r.returncode != 0:
            return False, f"build.py {kind} failed:\n" + (r.stdout + r.stderr)[-800:]
        pages[kind] = out
    bad = []
    for kind, script in PAGE_CHECKS:
        r = sh("node", script, pages[kind])
        if r.returncode != 0:
            text = r.stdout + r.stderr
            if "Cannot find module 'playwright'" in text or "Executable doesn't exist" in text:
                return None, "Playwright or its browser is missing (" + script + ")"
            bad.append(f"{script}:\n" + text.strip()[-800:])
    return (not bad), "\n".join(bad) or "page checks ok"


def push(ref_to, tries=3, base_branch=None):
    for i in range(tries):
        if base_branch:
            git("fetch", "-q", "origin", base_branch, check=False)
            if git("rebase", "-q", f"origin/{base_branch}", check=False).returncode != 0:
                git("rebase", "--abort", check=False)
                return False, "rebase conflict"
        r = git("push", "origin", f"HEAD:{ref_to}", check=False)
        if r.returncode == 0:
            return True, ""
        time.sleep(2 * (i + 1))
    return False, r.stderr.strip()[-400:]


def main(argv=None):
    ap = argparse.ArgumentParser(prog="safe_push.py")
    ap.add_argument("--to", default="main", help="target branch (default main)")
    ap.add_argument("--check", action="store_true", help="run the tests only, push nothing")
    a = ap.parse_args(argv)
    to_main = a.to == "main"
    base = "main"
    git("fetch", "-q", "origin", base, check=False)
    if to_main and not a.check:
        if git("rebase", "-q", "origin/main", check=False).returncode != 0:
            git("rebase", "--abort", check=False)
            print("FAILED: rebase onto main conflicts; nothing pushed")
            return 1
    rows = changed(f"origin/{base}")
    if not rows and to_main and not a.check:
        print("nothing to push")
        return 0
    if needs_tests(rows):
        ok, tail = run_tests()
        if not ok:
            print(tail)
            if a.check or not to_main:
                print("FAILED: tests red; fix before pushing")
                return 1
            hold = "hold/" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%MZ")
            pushed, err = push(hold)
            print(f"HELD: tests red, pushed to {hold} for the nightly fixer, main untouched" if pushed
                  else f"FAILED: tests red and the hold push failed too ({err})")
            return 2 if pushed else 1
    if a.check or not to_main:
        fresh = new_live_failures(f"origin/{base}")
        if fresh:
            print("\n".join(fresh))
            print("FAILED: live data checks green on main are red here (python -m unittest discover -s coach/tests/live); fix before pushing")
            return 1
    plan = plan_text_problems(rows)
    if plan:
        print("\n".join(plan))
        if a.check or not to_main:
            print("FAILED: key_check.py finds new plan problems; fix before pushing")
            return 1
        hold = "hold/" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%MZ")
        pushed, err = push(hold)
        print(f"HELD: key_check.py finds new plan problems, pushed to {hold} for the nightly fixer, main untouched" if pushed
              else f"FAILED: new plan problems and the hold push failed too ({err})")
        return 2 if pushed else 1
    if page_files(rows):
        ok, text = run_page_checks()
        if ok is None:
            print(f"page checks SKIPPED: {text}")
        elif not ok:
            print(text)
            if a.check or not to_main:
                print("FAILED: page checks red; fix before pushing")
                return 1
            hold = "hold/" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%MZ")
            pushed, err = push(hold)
            print(f"HELD: page checks red, pushed to {hold} for the nightly fixer, main untouched" if pushed
                  else f"FAILED: page checks red and the hold push failed too ({err})")
            return 2 if pushed else 1
        else:
            print(text)
    if a.check:
        print("tests ok" if needs_tests(rows) else "data only: no tests needed")
        return 0
    pushed, err = push(a.to, base_branch="main" if to_main else None)
    print(f"pushed to {a.to}" if pushed else f"FAILED: push to {a.to} ({err})")
    return 0 if pushed else 1


if __name__ == "__main__":
    sys.exit(main())
