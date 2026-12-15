"""Bike speed at easy effort: the bike engine tile for riders with no power meter and no indoor trainer (the athlete, Nov 14, 2026:
his dashboard request "Bike speed by heart rate 130", then "What about people that dont have power meters or indoor").

Without power, the only bike fitness signal in the data is how fast someone rides on flat ground at the same easy heart rate.
It is noisy (wind, stops, drafting in a group), so it is built only from the parts of outdoor rides that are fair to compare:

  - outdoor rides only (indoor speed is whatever the trainer says);
  - laps of 1 km or more that are nearly flat: climbing plus descending under 1.5% of the lap's distance;
  - lap average heart rate within 8 bpm of the athlete's own bike anchor (hr_anchor.py: 130 for the original athlete);
  - moving speed, so stops at lights do not count against the rider;
  - a ride counts with at least 3 km of such laps; its value is the distance-weighted speed of those laps.

The tile figure is the average of those rides over the last 28 days; the baseline (for the coach guide ladder: against your own
baseline from four or more weeks ago) is the average of rides 28 to 112 days ago. No population norm exists for speed at a
set heart rate, so the levels are the coach's guidance from the person (catalog ladder "guide"). Estimated.

Usage:
    python3 coach/tools/bike_speed.py     # print the rides that count and the figure
"""
import json
import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hr_anchor  # noqa: E402
import fit_ladder  # noqa: E402
import markers  # noqa: E402
import vo2_norms  # noqa: E402

MIN_LAP_M, MAX_GRADE, HR_BAND, MIN_RIDE_M = 1000.0, 0.015, 8, 3000.0
MPS_TO_MPH = 2.236936


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _outdoor_ride(t):
    t = str(t or "").lower()
    return ("cycl" in t or "rid" in t or "bik" in t) and "virtual" not in t and "indoor" not in t


def ride_value(laps, anchor):
    """Distance-weighted moving speed (mph) of the flat laps at the easy heart rate, with the metres that counted. None when
    under MIN_RIDE_M qualify. Pure."""
    dist = secs = 0.0
    for lap in laps or []:
        d, hr = _num(lap.get("distance")), _num(lap.get("averageHR"))
        sp = _num(lap.get("averageMovingSpeed")) or _num(lap.get("averageSpeed"))
        if not d or d < MIN_LAP_M or hr is None or not sp or sp <= 0:
            continue
        climb = (_num(lap.get("elevationGain")) or 0) + (_num(lap.get("elevationLoss")) or 0)
        if climb / d >= MAX_GRADE or abs(hr - anchor) > HR_BAND:
            continue
        dist += d
        secs += d / sp
    if dist < MIN_RIDE_M or not secs:
        return None
    return {"mph": round(dist / secs * MPS_TO_MPH, 2), "km": round(dist / 1000, 1)}


def rides(root=".", acts=(), anchor=None):
    """[{date, id, mph, km}] for every outdoor ride whose lap file has enough flat, easy laps, oldest first."""
    anchor = anchor or hr_anchor.current()["bike"]
    out = []
    for a in acts:
        if not _outdoor_ride(a.get("type")):
            continue
        try:
            d = date.fromisoformat(str(a.get("local_start") or "")[:10])
        except ValueError:
            continue
        p = os.path.join(root, "data", "activities", f"{a.get('activity_id')}.json")
        try:
            with open(p, encoding="utf-8") as fh:
                laps = ((json.load(fh).get("splits") or {}).get("lapDTOs")) or []
        except (OSError, ValueError):
            continue
        v = ride_value(laps, anchor)
        if v:
            out.append({"date": d, "id": str(a.get("activity_id")), **v})
    return sorted(out, key=lambda r: r["date"])


def scale(g, anchor, kg=None):
    """The general population scale for speed at the bike anchor (the athlete, Nov 14, 2026: "search and research for a basis of
    scale"): the same modelled adults as Bike power at 130 bpm (markers.easy_general: FRIEND VO2max on cycle tests for the
    athlete's age band and sex, the share of it a typical adult uses at that heart rate, ACSM watts) turned into speed on a flat,
    windless road with the power model Bike time already uses (markers.speed_for_watts: road bike on the hoods). Percentile
    levels as on every ranked tile (vo2_norms.FIT_BANDS). None with no age band and sex. Estimated. Pure."""
    n = markers.easy_general("bike", g, kg or markers.RIDER_KG, hr=anchor) if g else None
    if not n:
        return None
    norm = {"breakpoints": [[round(markers.speed_for_watts(w) * MPS_TO_MPH, 2), p] for w, p in n["breakpoints"]], "better": 1}
    rungs = [[lab, -1000.0 if lo is None else round(fit_ladder.value_at(norm, lo)[0], 2)] for lab, lo, _hi in vo2_norms.FIT_BANDS]
    # each level's speed edges, for the panel's level chart (chart_rows)
    edges = [[lab, None if lo is None else round(fit_ladder.value_at(norm, lo)[0], 2), None if hi is None else round(fit_ladder.value_at(norm, hi)[0], 2), lo, hi]
             for lab, lo, hi in vo2_norms.FIT_BANDS]
    return {"rungs": rungs, "edges": edges, "who": g["label"], "unit": "mph", "sign": 1, "label": f"{g['label'].capitalize()}, general population (modelled)",
            "rule": (f"Where your speed at {anchor} bpm sits among {g['label']}: the same modelled adults as Bike power at {anchor} bpm "
                     f"(FRIEND fitness tests, ACSM equations), turned into speed on a flat road with no wind with the power model Bike time uses "
                     f"(road bike on the hoods). Real roads with wind and corners read a little slower. Estimated.")}


def chart_rows(fig, sc, today=None, key="bikespeed_c"):
    """Rows for the Bike speed panel's level chart, the same chart as Bike power and every other Fitness panel (the athlete, Dec 4,
    2026: "bike speed at heart rate does not share the same styling as the other graphs and detailed info. this should be a
    standard"; alpha panel_standard): a page-only marker (section calc, so no list or skill picks it up) with tiers at the
    scale's speed edges, and one mpt point per counted ride, the 28-day average up to it (the figure the level reads), the
    ride's own speed in extra; with today past the last ride, a last point today at the tile's figure, so the chart ends where
    the tile reads. [] without a figure or a scale. Pure."""
    if not fig or not sc or not sc.get("edges"):
        return []
    rs = []
    for part in str(fig.get("rides") or "").split("|"):
        d, _, v = part.partition(" ")
        try:
            rs.append((date.fromisoformat(d), float(v)))
        except ValueError:
            continue
    if not rs:
        return []
    who, tiers = sc.get("who") or "adults", []
    for name, vlo, vhi, plo, phi in sc["edges"]:
        span = f"under {vhi:.1f}" if vlo is None else f"{vlo:.1f} and up" if vhi is None else f"{vlo:.1f} to {vhi:.1f}"
        pc = lambda x: f"{x:g}" if x in (99.5, 99, 95, 90, 80, 50, 20, 10) else f"{round(x)}"
        pct = (f"under the {pc(phi)}th percentile" if plo is None else f"past the {pc(plo)}th percentile" if phi is None else f"{pc(plo)}th to {pc(phi)}th percentile")
        tiers.append(f"{name}|{'' if vlo is None else vlo}|{'' if vhi is None else vhi}|{span} mph: {pct} of {who}, general population (modelled)|coach")
    out = [{"kind": "marker", "section": "calc", "order": 0, "key": key, "label": "Bike speed", "value": "", "unit": "mph", "sub": "", "status": "", "why": "", "how": "Dots: the 28-day average at each flat outdoor ride",
            "ev": "Estimated", "chart": "line", "better": 1, "tiers": ";".join(reversed(tiers)), "basis": "coach"}]
    for d, v in rs:
        w = [x for dd, x in rs if d - timedelta(days=27) <= dd <= d]
        out.append({"kind": "mpt", "key": key, "date": d.isoformat(), "value": float(f"{sum(w) / len(w):.1f}"), "extra": f"ride {v:.1f} mph"})  # rounded as the tile rounds
    if today and today > rs[-1][0] and fig.get("value") and not fig.get("stale"):  # an Out of date reading ends at its last ride
        out.append({"kind": "mpt", "key": key, "date": today.isoformat(), "value": float(fig["value"]), "extra": "28 days to today"})
    return out


STALE_KEEP_DAYS = 365  # an Out of date figure stays on the tile this long after the last counted ride


def _md(d):
    return f"{d:%b} {d.day}"


def figure(rs, today, anchor):
    """The catalog figure {value, unit, chip, note, baseline}. With no counted ride in 28 days but one in the last year, the last
    reading stays, marked Out of date (stale = the last ride's date), the way Bike power keeps its reading (the athlete, Dec 15, 2026:
    "Bike speed at 137 seems broken": with no outdoor ride since Nov 14 the Speed reading went blank and opened nothing). None
    with no counted ride in a year. Pure."""
    now = [r for r in rs if today - timedelta(days=27) <= r["date"] <= today]
    if not now:
        yr = [r for r in rs if today - timedelta(days=STALE_KEEP_DAYS) < r["date"] <= today]
        if not yr:
            return None
        last = yr[-1]["date"]
        at = [r for r in yr if last - timedelta(days=27) <= r["date"] <= last]
        v = sum(r["mph"] for r in at) / len(at)
        return {"value": f"{v:.1f}", "unit": "mph", "chip": "Flat outdoor miles", "sub": f"Last outdoor ride {_md(last)}", "baseline": None,
                "stale": last.isoformat(),
                "rides": "|".join(f"{r['date'].isoformat()} {r['mph']:.2f}" for r in yr),
                "note": f"No flat outdoor ride near {anchor} bpm in 4 weeks; Zwift rides do not count. This is your reading from the 4 weeks to {_md(last)}; it updates with your next outdoor ride. Estimated."}
    old = [r for r in rs if today - timedelta(days=112) <= r["date"] < today - timedelta(days=27)]
    mean = lambda xs: sum(r["mph"] for r in xs) / len(xs)
    km = sum(r["km"] for r in now)
    return {"value": f"{mean(now):.1f}", "unit": "mph", "chip": "Flat outdoor miles", "sub": f"{len(now)} ride{'s' if len(now) != 1 else ''}, 28 days",
            "baseline": round(mean(old), 2) if old else None,
            # each counted ride of the last year, "date mph|...", for the Speed chart on the Bike at 130 bpm tile (the athlete, Nov 15, 2026)
            "rides": "|".join(f"{r['date'].isoformat()} {r['mph']:.2f}" for r in rs if r["date"] > today - timedelta(days=365)),
            "note": f"{len(now)} ride{'s' if len(now) != 1 else ''} in 4 weeks, {km * 0.621371:.0f} flat miles near {anchor} bpm. Wind and group riding move it; read it over several rides. Estimated."}


if __name__ == "__main__":
    import csv
    acts = list(csv.DictReader(open("data/activities.csv"))) if os.path.exists("data/activities.csv") else []
    anc = hr_anchor.use(".")
    rs = rides(".", acts, anc["bike"])
    for r in rs[-12:]:
        print(r["date"], r["mph"], "mph", r["km"], "km")
    print(json.dumps(figure(rs, date.today(), anc["bike"]), default=str))
