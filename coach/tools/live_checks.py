"""The live data checks (coach/tests/live) that fail on today's files, each named by what is wrong (6.243.1).

the athlete, Dec 15, 2026 (Bike speed at 137 sat blank from Dec 12): the morning check-in said "Live data checks failing: every ready
metric has a figure" for four days. That names the test, not the tile, and nothing turned it into a fix. Now the line names
the item (`bikespeed: no figure and no line saying what fills it`), and the nightly fixer logs every failing check as a
finding (`loop.py live`), so a red live check is picked up the night it goes red.

    python3 coach/tools/live_checks.py      # print each failing check and what it names
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def parse(stderr):
    """[{check, detail}] from unittest's verbose stderr: one per FAIL or ERROR block, detail the first item the assertion
    names (a list's first extra element, else the AssertionError line). Pure."""
    out = []
    blocks = re.split(r"^={50,}\n", stderr, flags=re.M)
    for b in blocks:
        m = re.match(r"(FAIL|ERROR): (\w+) ", b)
        if not m:
            continue
        name = m.group(2).replace("test_", "", 1).replace("_", " ")
        ex = re.search(r"^First extra element 0:\n(.+)$", b, re.M)
        if ex:
            detail = ex.group(1).strip().strip("'\"")
            more = re.search(r"First list contains (\d+) additional element", b)
            n = int(more.group(1)) if more else 1
            if n > 1:
                detail += f" (and {n - 1} more)"
        else:
            last = [ln for ln in b.splitlines() if re.match(r"^\w*(Error|Exception)\b", ln)]
            detail = re.sub(r"^\w+: ", "", last[-1]) if last else ""
        out.append({"check": name, "detail": detail[:160]})
    return out


def run(root=None):
    """Failing live checks on the files in root, or None when the checks could not run (with the reason)."""
    root = root or ROOT
    if not os.path.isdir(os.path.join(root, "coach", "tests", "live")):
        return []
    try:
        r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "coach/tests/live"], cwd=root,
                           capture_output=True, text=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired) as e:
        return [{"check": "could not run", "detail": str(e)[:160]}]
    if r.returncode == 0:
        return []
    return parse(r.stderr) or [{"check": "unknown", "detail": "see python3 -m unittest discover -s coach/tests/live"}]


def flag_text(fails):
    """The check-in's data quality line, each failing check with what it names. Pure."""
    parts = [f"{f['check']} ({f['detail']})" if f.get("detail") else f["check"] for f in fails]
    return (f"Live data checks failing: {'; '.join(parts)}. Say it in the check-in's last line; the nightly fixer picks it up "
            f"(loop.py live).")


if __name__ == "__main__":
    for f in run():
        print(f"{f['check']}: {f['detail']}")
