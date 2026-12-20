"""Time a fitness test from its activity, one way every time (6.250.0; the athlete, Nov 26 and Dec 19, 2026).

A test result is the activity's moving time over the test's exact distance: moving time scaled from the distance the
activity covered to the test distance. Moving time leaves out standing still (a belt ramping up or stopping, a paused
cord pull, stepping off at the end); the scaling makes a 5.01 km run a 5.00 km result. Reads data/activities.csv, where
corrections from coach/activity_fixes.csv are already applied, so a console distance or the athlete's own moving time counts.

    python3 coach/tools/test_result.py <activity_id> [--km 5]

prints the minutes for benchmarks.json `value` and the m:ss for `text`, with the working line for the result's note.
"""
import argparse
import csv
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")


def mss(minutes):
    s = round(minutes * 60)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def precise(row, summary=None):
    """Moving minutes and km: the activity file's unrounded values, unless activities.csv carries a correction."""
    moving, dist = float(row.get("moving_min") or 0), float(row.get("distance_km") or 0)
    if summary is None:
        p = os.path.join(ROOT, "data", "activities", f"{row.get('activity_id')}.json")
        summary = (__import__("json").load(open(p)).get("summary") or {}) if os.path.exists(p) else {}
    sm, sd = (summary.get("movingDuration") or 0) / 60, (summary.get("distance") or 0) / 1000
    if sm and sd and abs(sm - moving) < 0.01 and abs(sd - dist) < 0.002:
        return sm, sd
    return moving, dist


def result(row, km, summary=None):
    """(value in minutes rounded to 0.01, text m:ss, note line) for one activities.csv row timed over `km`."""
    moving, dist = precise(row, summary)
    if moving <= 0 or dist <= 0:
        raise ValueError(f"activity {row.get('activity_id')} has no moving time or distance")
    if abs(dist - km) / km > 0.05:
        raise ValueError(f"activity {row.get('activity_id')} covered {dist:g} km, more than 5% off the {km:g} km test")
    m = moving * km / dist
    note = (f"Moving time {mss(moving)} for {dist:.2f} km, {km:g} km equivalent {mss(m)} (Calculated, test_result.py: "
            f"moving time over the exact distance); timer {mss(float(row.get('duration_min') or 0))}.")
    return round(m, 2), mss(m), note


def find(aid, path=None):
    for r in csv.DictReader(open(path or os.path.join(ROOT, "data", "activities.csv"))):
        if r["activity_id"] == str(aid):
            return r
    raise KeyError(f"activity {aid} not in activities.csv")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("activity_id")
    ap.add_argument("--km", type=float, default=5.0)
    a = ap.parse_args(argv)
    v, t, note = result(find(a.activity_id), a.km)
    print(f"value {v}\ntext {t}\n{note}")


if __name__ == "__main__":
    sys.exit(main())
