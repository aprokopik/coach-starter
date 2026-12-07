#!/usr/bin/env python3
"""Finished sessions still waiting for the coach's line (alpha done_card).

the athlete, Dec 6, 2026, on the Today card: "I dont want the coach notes [to] come with tomorrows 7:45, they should come after
coach gets the data." So the run that brings a session's data in (the daytime refresh after its Garmin pull, or the 7:45
check-in for anything a refresh missed) writes one row per finished planned session to coach/session_notes.csv, following
RUNBOOK Send 8a. This tool only finds them; the words are the coach's.

    python3 coach/tools/session_notes.py due [--date YYYY-MM-DD]

prints one JSON line per planned session of that day and the day before that has a matching activity in
data/activities.csv (same sport, or the plan row's alt_type, as calc.js week_view matches them) and no row yet in
coach/session_notes.csv. Exit 1 when there is none.
"""
import csv
import json
import os
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
NOTES = "coach/session_notes.csv"
SPORT_FIELDS = ("minutes", "upper_minutes", "fallback_minutes", "hr_cap", "target_rpe", "plan_say", "max_say")


def disc(kind, name=""):
    t = str(kind or "").lower()
    if "sauna" in str(name or "").lower():
        return "sauna"
    for key, words in (("swim", ("swim",)), ("bike", ("cycl", "ride", "bik", "zwift")), ("run", ("run",)),
                       ("strength", ("strength",)), ("hike", ("hik",)), ("walk", ("walk",))):
        if any(w in t for w in words):
            return key
    return "other"


def _csv(path):
    try:
        with open(path, newline="", encoding="utf-8") as fh:
            return list(csv.DictReader(fh))
    except FileNotFoundError:
        return []


def due(root=ROOT, day=None):
    day = day or datetime.now(ZoneInfo("America/New_York")).date()
    days = {(day - timedelta(days=1)).isoformat(), day.isoformat()}
    with open(os.path.join(root, "coach/week.json"), encoding="utf-8") as fh:
        plans = [r for r in json.load(fh).get("rows", []) if r.get("kind") == "day" and r.get("date") in days]
    noted = {(r.get("date"), str(r.get("order"))) for r in _csv(os.path.join(root, NOTES)) if (r.get("say") or "").strip()}
    acts = [a for a in _csv(os.path.join(root, "data/activities.csv")) if str(a.get("local_start", ""))[:10] in days]
    out = []
    for d in sorted(days):
        used = set()
        for p in sorted((r for r in plans if r["date"] == d), key=lambda r: r.get("order") or 0):
            if p.get("type") in ("rest", "test"):
                continue
            want = "run" if p.get("type") == "race" else p.get("type")
            same = [a for a in acts if a["local_start"][:10] == d and a["activity_id"] not in used]
            m = [a for a in same if disc(a.get("type"), a.get("name")) == want]
            if not m and p.get("alt_type"):
                m = [a for a in same if disc(a.get("type"), a.get("name")) == p["alt_type"]]
            if not m:
                continue
            used.update(a["activity_id"] for a in m)
            if (d, str(p.get("order"))) in noted:
                continue
            out.append({"date": d, "order": p.get("order"), "type": p.get("type"), "title": p.get("title"),
                        **{k: p.get(k) for k in SPORT_FIELDS if p.get(k) not in (None, "")},
                        "activities": [{k: a.get(k) for k in ("activity_id", "type", "duration_min", "distance_mi",
                                                              "avg_hr", "max_hr", "avg_power_w", "norm_power_w")} for a in m]})
    return out


def main(argv):
    if not argv or argv[0] != "due":
        print(__doc__)
        return 2
    day = date.fromisoformat(argv[argv.index("--date") + 1]) if "--date" in argv else None
    rows = due(day=day)
    for r in rows:
        print(json.dumps(r))
    return 0 if rows else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
