"""The dashboard's size limits, with headroom and a warning step (6.165.0; the athlete picked "Only when I must act", Nov 21, 2026).

Why: from Nov 15 to 21 the limits sat at the exact size of the day, so 7 of 21 failed runs were a few bytes over
(144 bytes on Nov 21), each raise needed a Merge (about 40 in 7 days), and a post merge data rebuild could tip main red.
Now each limit sits about 15% above the Nov 21 size, a WARNING shows from 90% (the run stays green, the nightly fixer
trims), and only 100% fails. Raise a cap only with the athlete's Merge and a CHANGELOG line saying why; the history of the
earlier raises is in coach/tests/test_dashboard_speed.py and CHANGELOG.md.

    python3 coach/tools/size_budget.py          # from the repo root: one line per budget; exit 1 when one is over
"""
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
DASH = os.path.join(ROOT, "coach", "dashboard")

# Page files count what the phone gets (6.190.4; the athlete picked option A "Count what the phone gets", Dec 3, 2026):
# the packed copy with comments and indentation dropped, as pack_dashboard.py makes it with no tool (packed_page_bytes).
# Why: on Dec 3 the repo files stood at 1,358,286 of 1,415,000 bytes (96%), growing about 10 KB a day, and about
# 170 KB of that was comments (the Why notes) that the phone never downloads. Counting repo bytes pushed toward deleting
# the notes that stop repeat bugs; counting packed bytes measures the speed cost itself. The cap is a fresh base with
# the same rule as Nov 21: the packed size on Dec 3, 2026 (1,119,906) + 15%. The other budgets still count repo bytes.
CAP = {
    "page files": 1_288_000,   # packed page files: 1,119,906 on Dec 3, 2026 + 15% (was 1,415,000 repo bytes)
    "coach.json": 1_311_000,   # the coach dataset: 1,139,972 on Nov 21, 2026 (old cap 1,140,000) + 15%
    "garmin csv": 220_000,     # data/summary.csv + data/activities.csv: 182,412 on Nov 21 (83%), unchanged
}
WARN = 0.90


def page_bytes(root=ROOT):
    """Repo bytes of every .js/.css plus index.html, as written (kept for the record; the budget reads packed_page_bytes)."""
    d = os.path.join(root, "coach", "dashboard")
    return sum(os.path.getsize(os.path.join(d, n)) for n in os.listdir(d)
               if n.endswith((".js", ".css")) or n == "index.html")


def packed_text(name, text):
    """The page file as the phone gets it with no minifier: the same steps as pack_dashboard.small without terser
    (scripts lose comment-only lines and indentation, styles and markup lose comments and indentation). With terser the
    published copy is smaller still, so this is the upper bound and needs no node or network in CI."""
    sys.path.insert(0, os.path.join(ROOT, "coach", "tools"))
    import pack_dashboard
    if name.endswith(".js"):
        return text if name == "charts.js" else pack_dashboard.plain(text)
    return pack_dashboard.small(name, text)


def packed_page_bytes(root=ROOT):
    d = os.path.join(root, "coach", "dashboard")
    total = 0
    for n in sorted(os.listdir(d)):
        if n.endswith((".js", ".css")) or n == "index.html":
            with open(os.path.join(d, n), encoding="utf-8") as fh:
                total += len(packed_text(n, fh.read()).encode("utf-8"))
    return total


def measure(root=ROOT):
    return {
        "page files": packed_page_bytes(root),
        "coach.json": os.path.getsize(os.path.join(root, "coach", "dashboard", "coach.json")),
        "garmin csv": sum(os.path.getsize(os.path.join(root, "data", f)) for f in ("summary.csv", "activities.csv")),
    }


# Growth (6.192.0; the athlete, Dec 4, 2026, "add on" to the trims he picked): coach.json went from 92% on Nov 30 to 96% on
# Dec 4 and the first warning came at 96%. The trend line says how fast each data budget grows over the last week and
# when it reaches 90% and 100%, and warns while 100% is under SOON days away, so a trim is due before the 90% line.
# It reads the sizes a week back from git history, so it needs the commits (the nightly fixer fetches them first); a
# shallow clone, as in CI, prints no trend.
TREND = {"coach.json": ["coach/dashboard/coach.json"], "garmin csv": ["data/summary.csv", "data/activities.csv"]}
DAYS = 7
SOON = 21


def _git(root, *args):
    import subprocess
    try:
        return subprocess.run(["git", "-C", root, *args], capture_output=True, text=True, timeout=30).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def size_back(paths, days=DAYS, root=ROOT):
    """(days between, bytes) of paths in the last commit at least `days` before HEAD's, or None without that history."""
    head = _git(root, "log", "-1", "--format=%ct", "HEAD")
    if not head:
        return None
    rev = _git(root, "rev-list", "-1", f"--before={int(head) - days * 86400}", "HEAD")
    if not rev:
        return None
    when = _git(root, "log", "-1", "--format=%ct", rev)
    total = 0
    for p in paths:
        n = _git(root, "cat-file", "-s", f"{rev}:{p}")
        if not n.isdigit():
            return None
        total += int(n)
    return (int(head) - int(when)) / 86400, total


def trend(name, size, cap, back):
    """One line: growth a day and days to 90% and 100%; (line, soon) or None when there is no history."""
    if not back or back[0] <= 0:
        return None
    per_day = (size - back[1]) / back[0]
    if per_day <= 0:
        return f"{name}: {per_day / 1000:+.1f} KB a day over {back[0]:.0f} days, not growing", False
    to = lambda frac: max(0.0, (cap * frac - size) / per_day)  # noqa: E731
    warn = "past 90%" if size >= cap * WARN else f"90% in about {to(WARN):.0f} days"
    return (f"{name}: +{per_day / 1000:.1f} KB a day over {back[0]:.0f} days; {warn}, "
            f"100% in about {to(1.0):.0f} days"), to(1.0) < SOON


def state(size, cap, warn=WARN):
    if size > cap:
        return "over"
    return "warn" if size >= cap * warn else "ok"


def report(sizes):
    """[(name, size, cap, state)] for each budget."""
    return [(k, sizes[k], CAP[k], state(sizes[k], CAP[k])) for k in CAP if k in sizes]


def main(root=ROOT):
    rows = report(measure(root))
    for name, size, cap, st in rows:
        pct = 100 * size / cap
        line = f"{name}: {size:,} of {cap:,} bytes ({pct:.0f}%)"
        if st == "over":
            print(f"::error::{line}: over the limit. Trim it, or raise the cap in coach/tools/size_budget.py with the athlete's Merge")
        elif st == "warn":
            print(f"::warning::{line}: past {int(WARN * 100)}%, trim before it fails (the nightly fixer picks this up)")
        else:
            print(line)
    sizes = {name: size for name, size, *_ in rows}
    for name, paths in TREND.items():
        t = trend(name, sizes[name], CAP[name], size_back(paths, root=root)) if name in sizes else None
        if t:
            print(f"::warning::{t[0]}: trim before it gets there" if t[1] else t[0])
    return 1 if any(st == "over" for *_, st in rows) else 0


if __name__ == "__main__":
    sys.exit(main())
