"""Learned lift pace: minutes a set, from the person's own watch-timed lifts (the athlete, Dec 7, 2026, option A "Learn your pace").

Until 6.226.0 the Lifts tab sized a session at a hand-set 2 min to set up plus 1.25 min a set (1.75 for a per-side lift).
Checked against the watch (Nov 2 to Dec 2, 2026) that read about 1.7 times too short, so a 30 min day listed about
20 sets and the athlete finished about 12 to 16. The pace now comes from the data:

  per session: (watch minutes - SETUP) / set units, where a set is 1 unit and a per-side set is PER_SIDE units
  pace = the median of the last WINDOW sessions that have both a watch strength activity and logged sets

The median keeps one long day (extra lifts done but not logged, a phone call) from moving it. A session whose note says
more was done than logged ("also did", "extra") is left out. Fewer than MIN_SESSIONS sessions: the old 1.25 stays.
The pace is kept between FLOOR and CEIL so one bad sync cannot make a session read empty or endless.

One home: the page (lifts.js, coach.json row kind lift_pace) and the morning facts (facts.json lift_pace) read this file.

  python3 coach/tools/lift_pace.py          print the pace and the sessions behind it
"""
import csv
import json
import os
import re
import statistics
import sys
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SETUP = 2.0          # min to set up a session (unchanged from 6.62.0)
PER_SIDE = 1.4       # a per-side set takes 1.4 sets of time (1.75 / 1.25, the old ratio)
DEFAULT = 1.25       # min a set before there is enough data
WINDOW = 8           # sessions
MIN_SESSIONS = 3
MAX_AGE_DAYS = 120   # older sessions say little about today's routine
FLOOR, CEIL = 1.0, 3.0
EXTRA = re.compile(r"\balso did\b|\bextra\b|\bmore than (listed|logged)\b", re.I)


def _csv(root, rel):
    p = os.path.join(root, rel)
    if not os.path.exists(p):
        return []
    with open(p, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def _per_side(root):
    try:
        with open(os.path.join(root, "coach", "exercises.json"), encoding="utf-8") as fh:
            rows = json.load(fh).get("rows", [])
    except (OSError, ValueError):
        return set()
    return {r["id"] for r in rows if r.get("id") and r.get("per_side")}


def sessions(root=ROOT, today=None):
    """[{date, sets, units, watch_min, pace, used, why}] oldest first, for days with logged sets."""
    today = today or date.today()
    side = _per_side(root)
    logged, notes = {}, {}
    for r in _csv(root, "coach/strength_log.csv"):
        if not str(r.get("reps") or "").strip():
            continue
        d = r.get("date") or ""
        n, u = logged.get(d, (0, 0.0))
        logged[d] = (n + 1, u + (PER_SIDE if r.get("exercise_id") in side else 1.0))
        if r.get("note"):
            notes[d] = r["note"]
    watch = {}
    for a in _csv(root, "data/activities.csv"):
        if "strength" in str(a.get("type") or "").lower():
            try:
                watch[a["local_start"][:10]] = watch.get(a["local_start"][:10], 0.0) + float(a.get("duration_min") or 0)
            except ValueError:
                pass
    out = []
    for d in sorted(logged):
        n, u = logged[d]
        w = watch.get(d)
        row = {"date": d, "sets": n, "units": round(u, 1), "watch_min": round(w, 1) if w else None, "pace": None, "used": False, "why": ""}
        try:
            old = date.fromisoformat(d) < today - timedelta(days=MAX_AGE_DAYS)
        except ValueError:
            continue
        if not w:
            row["why"] = "no watch activity"
        elif old:
            row["why"] = "older than 120 days"
        elif EXTRA.search(notes.get(d, "")):
            row["why"] = "note says more was done than logged"
        elif w <= SETUP or u <= 0:
            row["why"] = "too short to read"
        else:
            row["pace"] = round((w - SETUP) / u, 2)
            row["used"] = True
        out.append(row)
    used = [r for r in out if r["used"]][-WINDOW:]
    keep = {r["date"] for r in used}
    for r in out:
        if r["used"] and r["date"] not in keep:
            r["used"], r["why"] = False, "outside the last 8"
    return out


def pace(root=ROOT, today=None):
    """{min_per_set, per_side, setup, n, from, to, learned}: the median of the last WINDOW usable sessions."""
    used = [r for r in sessions(root, today) if r["used"]]
    if len(used) < MIN_SESSIONS:
        return {"min_per_set": DEFAULT, "per_side": round(DEFAULT * PER_SIDE, 2), "setup": SETUP, "n": len(used),
                "from": "", "to": "", "learned": False}
    m = statistics.median(r["pace"] for r in used)
    m = round(min(CEIL, max(FLOOR, m)) * 20) / 20  # nearest 0.05 min
    return {"min_per_set": m, "per_side": round(m * PER_SIDE, 2), "setup": SETUP, "n": len(used),
            "from": used[0]["date"], "to": used[-1]["date"], "learned": True}


def fits(minutes, p):
    """Plain sets that fit in a session of `minutes` at pace p."""
    return max(0, int((minutes - p["setup"]) / p["min_per_set"]))


def row(root=ROOT, today=None):
    """The coach.json row the Lifts tab reads (lifts.js pace())."""
    return {"kind": "lift_pace", **pace(root, today)}


def section(today, root=ROOT):
    """facts.json lift_pace: the pace and one line the morning coach sizes lift rows by."""
    p = pace(root, today)
    if p["learned"]:
        say = (f"Lift pace {p['min_per_set']:g} min a set ({p['per_side']:g} per side) plus {p['setup']:g} to set up: the median of "
               f"the last {p['n']} watch-timed lifts ({p['from']} to {p['to']}). A 25 min lift fits about {fits(25, p)} sets, "
               f"30 min about {fits(30, p)}. Size each strength row's minutes and lifts by it.")
    else:
        say = f"Lift pace not learned yet ({p['n']} watch-timed lifts; needs {MIN_SESSIONS}): {DEFAULT:g} min a set."
    return {**p, "say": say}


def main(argv):
    for r in sessions():
        print(f"{r['date']}  {r['sets']:>2} sets  {r['units']:>4} units  watch {r['watch_min'] or '-':>5}  "
              f"{(str(r['pace']) + ' min/set') if r['pace'] else '':<13} {'used' if r['used'] else r['why']}")
    print(section(date.today())["say"])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
