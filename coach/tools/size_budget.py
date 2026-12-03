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
    return 1 if any(st == "over" for *_, st in rows) else 0


if __name__ == "__main__":
    sys.exit(main())
