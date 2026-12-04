#!/usr/bin/env python3
"""Finish line: what the next A race triathlon would take today, and what moves it most (alpha finish_line, 6.191.0).

the athlete picked it Dec 2, 2026 ("A and B") from three proposals rendered on the real page. It answers two questions with his
own latest numbers: how far inside the cutoffs he is, and which change buys the most race time (bike is his main
improvement area, and the weight goal sits beside it).

Model (coach/engine/finish_line.json; each number has a LIBRARY.md evidence map row; Estimated):
- swim: the newest Swim pace tile (pool, per 100 yd) over the race swim
- bike: FTP (newest benchmarks.json result) x bike_share_of_ftp, through the same flat road power model as markers.py
  (CDA, CRR, RHO, bike mass, drivetrain) at the 7 day average weight; a windy day adds wind_bike to the bike time
- run: the newest 5K result by Riegel's endurance rule to the race run, times run_off_bike for running after the bike
- transitions_min for T1 and T2 together
- levers: each one change on its own (aero position, +FTP, a faster 5K, a faster swim, the weight target), as minutes saved

    python3 coach/tools/finish_line.py          print the estimate and the levers as JSON
Rows for coach.json come from rows(today, rows_so_far, root): kind finish_est (one), finish_cut (one per cutoff, the margin on a
windy day; RULES 10) and finish_lever (one per lever).
Standard library only.
"""
import csv
import datetime as dt
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import markers  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
RULE = "coach/engine/finish_line.json"
MI = 1609.344
YD = 0.9144


def _load(rel, root, default=None):
    try:
        with open(os.path.join(root, rel)) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def clock(v):
    """'2:10' or '25:18' or '1:02:03' -> minutes. None when it does not read."""
    parts = str(v or "").strip().split(":")
    try:
        nums = [float(p) for p in parts]
    except ValueError:
        return None
    if len(nums) == 2:
        return nums[0] + nums[1] / 60
    if len(nums) == 3:
        return nums[0] * 60 + nums[1] + nums[2] / 60
    return None


def legs(distance):
    """'1.2 mi swim, 56 mi bike, 13.1 mi run' -> {'swim': metres, 'bike': metres, 'run': metres}."""
    out = {}
    for n, u, leg in re.findall(r"([\d.]+)\s*(mi|km|m|yd)\s+(swim|bike|run)", str(distance or "")):
        f = {"mi": MI, "km": 1000, "m": 1, "yd": YD}[u]
        out[leg] = float(n) * f
    return out if len(out) == 3 else None


def next_a_tri(today, root):
    rows = (_load("coach/races.json", root, {}) or {}).get("rows", [])
    tris = [r for r in rows if r.get("kind") == "race" and r.get("priority") == "A" and str(r.get("sport", "")).lower() == "triathlon"
            and str(r.get("date", "")) >= today.isoformat() and legs(r.get("distance"))]
    return sorted(tris, key=lambda r: r["date"])[0] if tris else None


def latest_result(key, root):
    rows = [r for r in (_load("coach/benchmarks.json", root, {}) or {}).get("rows", []) if r.get("kind") == "result" and r.get("key") == key]
    return sorted(rows, key=lambda r: r.get("date", ""))[-1] if rows else None


def block_start(today, root):
    """The first day of the plan.json block that holds today; None between blocks."""
    for b in (_load("coach/plan.json", root, {}) or {}).get("rows", []):
        if b.get("kind") == "block" and b.get("start", "") <= today.isoformat() <= b.get("end", ""):
            return b["start"]
    return None


def result_before(key, day, root):
    """The newest test of this key dated before day: what was known when the block began."""
    rows = [r for r in (_load("coach/benchmarks.json", root, {}) or {}).get("rows", [])
            if r.get("kind") == "result" and r.get("key") == key and r.get("date", "") < day]
    return sorted(rows, key=lambda r: r["date"])[-1] if rows else None


def since_block(today, inp, rule, race_legs, now, root):
    """The estimate from the tests as they stood on the block's first day, against today's. Swim pace and weight stay at
    today's values (neither has a dated test history here), so the change is the bike and run tests only. {} with no
    block, or no test older than the block."""
    start = block_start(today, root)
    f0, k0 = (result_before("ftp", start, root), result_before("5k", start, root)) if start else (None, None)
    if not (f0 or k0):
        return {}
    ftp0, k50 = float(f0["value"]) if f0 else inp["ftp"], float(k0["value"]) if k0 else inp["fivek"]
    then = estimate(inp, rule, race_legs, ftp=ftp0, fivek=k50)
    return {"since_date": start, "since_calm": hm(then["calm"]), "since_min": round(then["calm"] - now["calm"]),
            "since_ftp_w": round(ftp0), "since_fivek": mss(k50)}


def weight_lb(root, days=7):
    try:
        with open(os.path.join(root, "data/summary.csv")) as fh:
            ws = [float(r["weight_lb"]) for r in csv.DictReader(fh) if (r.get("weight_lb") or "").strip()]
    except (OSError, ValueError, KeyError):
        return None
    ws = ws[-days:]
    return sum(ws) / len(ws) if ws else None


def bike_min(ftp, wlb, metres, share, cda=None):
    """Minutes for a flat ride at share x FTP, markers.py's power model at this rider's weight (and a CdA when a lever sets one)."""
    w = ftp * share * markers.DRIVETRAIN
    kg = wlb * 0.45359237 + markers.BIKE_KG
    a = cda if cda is not None else markers.CDA
    lo, hi = 0.5, 25.0
    for _ in range(60):
        v = (lo + hi) / 2
        lo, hi = (v, hi) if 0.5 * markers.RHO * a * v ** 3 + markers.CRR * kg * 9.81 * v < w else (lo, v)
    v = (lo + hi) / 2
    return metres / v / 60, v * 3600 / MI


def run_min(fivek_min, metres, expo, off):
    return fivek_min * (metres / 5000) ** expo * off


def estimate(inp, rule, race_legs, **over):
    """{swim, t, bike, run, calm, wind, mph} minutes for one set of inputs (over: ftp, wlb, fivek, swim100, cda)."""
    i = {**inp, **over}
    swim = i["swim100"] * race_legs["swim"] / (100 * YD)
    bike, mph = bike_min(i["ftp"], i["wlb"], race_legs["bike"], rule["bike_share_of_ftp"], i.get("cda"))
    run = run_min(i["fivek"], race_legs["run"], rule["run_riegel_exponent"], rule["run_off_bike"])
    t = rule["transitions_min"]
    calm = swim + t + bike + run
    return {"swim": swim, "t": t, "bike": bike, "run": run, "calm": calm, "wind": calm + bike * (rule["wind_bike"] - 1), "mph": mph}


def cutoffs(race):
    """'swim|1:10;bike|5:30;run|8:30' -> [(leg, minutes from the start)]."""
    out = []
    for part in str(race.get("cutoffs") or "").split(";"):
        if "|" in part:
            leg, v = part.split("|", 1)
            m = clock(v.strip() + ":00")  # cutoffs are h:mm from the start
            if m:
                out.append((leg.strip(), m))
    return out


def margins(race, e):
    """[(leg, cutoff minutes, spare minutes)] for every cutoff, on the windy estimate (RULES 10: a forecast states the margin
    to every cutoff). The bike cutoff counts from the start, with T1 taken as half the transitions."""
    at = {"swim": e["swim"], "bike": e["swim"] + e["t"] / 2 + e["bike"] + (e["wind"] - e["calm"]), "run": e["wind"]}
    return [(leg, m, m - at[leg]) for leg, m in cutoffs(race) if leg in at]


def inputs(today, rows_so_far, root):
    """The newest FTP, 5K, swim pace and 7 day weight, with where each came from. None when any is missing."""
    ftp, k5 = latest_result("ftp", root), latest_result("5k", root)
    sw = next((r for r in rows_so_far if r.get("kind") == "marker" and r.get("key") == "swim"), None)
    wlb = weight_lb(root)
    swim100 = clock(sw.get("value")) if sw and "100 yd" in str(sw.get("unit", "")) else None
    if not (ftp and k5 and swim100 and wlb):
        return None
    return {"ftp": float(ftp["value"]), "ftp_date": ftp["date"], "fivek": float(k5["value"]), "fivek_date": k5["date"],
            "swim100": swim100, "swim_text": str(sw.get("value")), "wlb": wlb}


def hm(m):
    m = int(round(m))
    return f"{m // 60}:{m % 60:02d}"


def mss(m):
    s = int(round(m * 60))
    return f"{s // 60}:{s % 60:02d}"


def levers(inp, rule, race_legs, base, root):
    prof = _load("coach/athlete/profile.json", root, {}) or {}
    target = (prof.get("weight") or {}).get("target_hi")
    out = []
    for lv in rule.get("levers", []):
        k = lv["key"]
        if k == "aero":
            e, change = estimate(inp, rule, race_legs, cda=lv["cda"]), lv.get("change", "")
        elif k == "ftp":
            e, change = estimate(inp, rule, race_legs, ftp=inp["ftp"] + lv["add_w"]), f"{inp['ftp']:.0f} to {inp['ftp'] + lv['add_w']:.0f} W"
        elif k == "run":
            f = inp["fivek"] - lv["faster_s"] / 60
            e, change = estimate(inp, rule, race_legs, fivek=f), f"{mss(inp['fivek'])} to {mss(f)}"
        elif k == "swim":
            f = inp["swim100"] - lv["faster_s_per_100"] / 60
            e, change = estimate(inp, rule, race_legs, swim100=f), f"{mss(inp['swim100'])} to {mss(f)} /100 yd"
        elif k == "weight":
            if not target or target >= inp["wlb"]:
                continue
            e, change = estimate(inp, rule, race_legs, wlb=float(target)), f"{inp['wlb']:.1f} to {float(target):g} lb"
        else:
            continue
        out.append({"key": k, "label": lv["label"], "change": change, "save_min": round(base["calm"] - e["calm"], 1)})
    out.sort(key=lambda r: -r["save_min"])
    for n, r in enumerate(out, 1):
        r["order"] = n
    return out


def rows(today, rows_so_far, root=ROOT):
    """coach.json rows: one finish_est and the finish_lever rows; [] with no A race triathlon or a missing input."""
    rule = _load(RULE, root)
    race = next_a_tri(today, root)
    inp = inputs(today, rows_so_far, root) if race and rule else None
    if not inp:
        return []
    rl = legs(race["distance"])
    e = estimate(inp, rule, rl)
    cuts = margins(race, e)
    wb = e["bike"] + (e["wind"] - e["calm"])
    est = {"kind": "finish_est", "race_id": race.get("race_id"), "race": race.get("name"), "date": race["date"],
           "days": (dt.date.fromisoformat(race["date"]) - today).days,
           "calm": hm(e["calm"]), "wind": hm(e["wind"]), "calm_min": round(e["calm"], 1), "wind_min": round(e["wind"], 1),
           "swim_min": round(e["swim"], 1), "t_min": round(e["t"], 1), "bike_min": round(e["bike"], 1), "run_min": round(e["run"], 1),
           "swim": hm(e["swim"]), "t": hm(e["t"]), "bike": hm(e["bike"]), "run": hm(e["run"]), "bike_mph": round(e["mph"], 1), "run_pace": mss(e["run"] / (rl["run"] / MI)),
           "ftp_w": round(inp["ftp"]), "ftp_date": inp["ftp_date"], "fivek": mss(inp["fivek"]), "fivek_date": inp["fivek_date"],
           "swim100": inp["swim_text"], "weight_lb": round(inp["wlb"], 1),
           # the windy day as it runs, minutes from the start (the timeline draws these against the cutoffs)
           "bike_wind": hm(wb), "w_swim_end": round(e["swim"], 1), "w_bike_start": round(e["swim"] + e["t"] / 2, 1),
           "w_bike_end": round(e["swim"] + e["t"] / 2 + wb, 1), "w_run_start": round(e["swim"] + e["t"] + wb, 1),
           "basis": "Estimated: flat course power model, Riegel run, the newest tests; a model, not a goal",
           **since_block(today, inp, rule, rl, e, root)}
    least = min((c[2] for c in cuts), default=None)
    cut_rows = [{"kind": "finish_cut", "order": n, "leg": leg, "cut": hm(m), "cut_min": m, "spare": hm(max(0, sp)), "spare_min": round(sp, 1),
                 "tightest": sp == least} for n, (leg, m, sp) in enumerate(cuts, 1)]
    return [est] + cut_rows + [{"kind": "finish_lever", **lv} for lv in levers(inp, rule, rl, e, root)]


def main():
    tz = (_load("coach/athlete/profile.json", ROOT, {}) or {}).get("timezone") or "America/New_York"
    from zoneinfo import ZoneInfo
    today = dt.datetime.now(ZoneInfo(tz)).date()
    cj = __import__("coach_json").decode((_load("coach/dashboard/coach.json", ROOT, {}) or {}).get("rows", []))  # words put back (6.192.0)
    print(json.dumps(rows(today, cj), indent=1))


if __name__ == "__main__":
    main()
