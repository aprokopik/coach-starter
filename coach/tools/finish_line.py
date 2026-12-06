#!/usr/bin/env python3
"""Finish line: what every A race would take today, and what moves it most (alpha finish_line, 6.191.0; all A races 6.193.0).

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

All A races (the athlete, Dec 3, 2026: "Id like finishline to be a utility used for all A series races"; he picked "B. List of A
races"): one finish_est per A race with a model, nearest first, and every finish_cut and finish_lever row carries its race_id.
- a full distance triathlon (bike leg of 100 mi or more) takes the "full" numbers in the rule file over the 70.3 ones
- a trail race: his longest finished trail race (races.json stats), as whole-day minutes per effort km (km + climb m / 100),
  carried to the race's effort km by Riegel's rule; a steady day uses run_riegel_exponent, a hard fade trail.fade_exponent.
  The margin is stated on the hard fade day, as the triathlon states it on the windy day (RULES 10).
- an A race with no model (an adventure race) gets no rows

    python3 coach/tools/finish_line.py          print the estimate and the levers as JSON
Rows for coach.json come from rows(today, rows_so_far, root): kind finish_est (one per race), finish_cut (one per cutoff, the
margin on the slower day; RULES 10) and finish_lever (one per lever, triathlons only).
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
import race_rows  # noqa: E402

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


TIERS = ("A", "B")  # B races from 6.205.0 (the athlete, Dec 4, 2026: "Include B races in finish line")


def a_races(today, root):
    """Every A and B race from today on, and every C race he is registered for (6.206.0; the athlete, Dec 6, 2026: "throw in any
    C-tier races that we're signed up for"), nearest first (the name is from when the list held A races only)."""
    rows = (_load("coach/races.json", root, {}) or {}).get("rows", [])
    return sorted((r for r in rows if r.get("kind") == "race" and str(r.get("date", "")) >= today.isoformat()
                   and (r.get("priority") in TIERS or (r.get("priority") == "C" and r.get("status") == "registered"))),
                  key=lambda r: r["date"])


def tri_rule(rule, race_legs):
    """The 70.3 numbers, with the "full" ones over them when the bike leg is a full distance one."""
    full = rule.get("full") or {}
    if race_legs["bike"] >= full.get("min_bike_mi", 1e9) * MI:
        return {**rule, **{k: v for k, v in full.items() if k != "min_bike_mi"}}
    return rule


def course(race):
    """(effort km, where it came from) for a trail race: the course on file, else '110 km, about 7,200 m climb' read from
    the distance text. None when neither reads."""
    if race.get("course_km"):
        return race_rows.effort_km({"km": float(race["course_km"]), "gain_m": float(race.get("course_gain_m") or 0)}), "course on file"
    d = str(race.get("distance") or "")
    km, up = re.search(r"([\d.]+)\s*km", d), re.search(r"([\d,]+)\s*m\s+(?:of\s+)?climb", d)
    if km and up:
        return race_rows.effort_km({"km": float(km.group(1)), "gain_m": float(up.group(1).replace(",", ""))}), "read from the race's distance line"
    return None


def trail_ref(today, root):
    """His longest finished trail race with a distance, climb and finish time on file: {name, date, effort_km, min}."""
    out = []
    for r in (_load("coach/races.json", root, {}) or {}).get("rows", []):
        if r.get("status") != "done" or str(r.get("sport", "")).lower() != "trail run" or str(r.get("date", "")) > today.isoformat():
            continue
        st = {u.strip(): v.strip() for v, u in (p.split("|", 1) for p in str(r.get("stats") or "").split(";") if "|" in p)}
        try:
            ekm = float(st["mi"].replace(",", "")) * MI / 1000 + float(st["ft climbed"].replace(",", "")) * 0.3048 / 100
        except (KeyError, ValueError):
            continue
        m = clock(st.get("finish", "") + ":00")
        if m:
            out.append({"name": r.get("name"), "date": r["date"], "effort_km": ekm, "min": m, "finish": st["finish"]})
    return max(out, key=lambda x: x["effort_km"]) if out else None


def trail_rows(today, race, rule, root):
    """finish_est and finish_cut rows for one trail race; [] without a course, a finish cutoff or a finished trail race."""
    c, ref, tr = course(race), trail_ref(today, root), rule.get("trail") or {}
    cuts = [m for leg, m in cutoffs(race) if leg == "finish"]
    if not (c and ref and cuts and tr.get("fade_exponent")):
        return []
    ekm, src = c
    steady = ref["min"] * (ekm / ref["effort_km"]) ** rule["run_riegel_exponent"]
    fade = ref["min"] * (ekm / ref["effort_km"]) ** tr["fade_exponent"]
    cut, sp = cuts[-1], cuts[-1] - fade
    rid = race.get("race_id")
    est = {"kind": "finish_est", "sport": "trail", "race_id": rid, "race": race.get("name"), "date": race["date"],
           "days": (dt.date.fromisoformat(race["date"]) - today).days,
           "calm": hm(steady), "wind": hm(fade), "calm_min": round(steady, 1), "wind_min": round(fade, 1),
           "lo_label": "steady day", "hi_label": "with a hard fade",
           "effort_km": round(ekm, 1), "course_src": src, "pace": mss(steady / ekm), "pace_fade": mss(fade / ekm), "need_pace": mss(cut / ekm),
           "ref": ref["name"], "ref_date": ref["date"], "ref_finish": ref["finish"], "ref_effort_km": round(ref["effort_km"], 1),
           "ref_pace": mss(ref["min"] / ref["effort_km"]),
           "basis": "Estimated: your longest finished trail race carried to this course by effort km; a model, not a goal",
           **last_cut(cut, sp)}
    return [est, {"kind": "finish_cut", "race_id": rid, "order": 1, "leg": "finish", "cut": hm(cut), "cut_min": cut, **spare(sp), "tightest": True}]


def spare(sp):
    """A margin for the page: the time to spare, or the time over when the estimate is past the cutoff."""
    return {"spare": hm(abs(sp)), "spare_min": round(sp, 1), "over": sp < 0}


def last_cut(cut, sp):
    """The finish cutoff on the estimate row itself, for the list of A races."""
    return {"cut": hm(cut), "cut_min": cut, **spare(sp)}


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
    """coach.json rows for every A and B race with a model, nearest first; [] with none."""
    rule = _load(RULE, root)
    if not rule:
        return []
    inp, out = inputs(today, rows_so_far, root), []
    for race in a_races(today, root):
        sport = str(race.get("sport", "")).lower()
        if sport == "triathlon" and inp and legs(race.get("distance")):
            new = tri_rows(today, race, inp, rule, root)
        elif sport == "trail run":
            new = trail_rows(today, race, rule, root)
        elif sport == "ride" and inp:
            new = ride_rows(today, race, inp, rule, root)
        elif sport == "run" and inp:
            new = run_rows(today, race, inp, rule)
        else:
            new = []
        for r in new:
            if r["kind"] == "finish_est":
                r["tier"] = race.get("priority")
        out += new
    return out


def ride_ref(today, root):
    """His longest finished ride with a distance, climb and speed on file, shown beside a ride estimate as a check."""
    out = []
    for r in (_load("coach/races.json", root, {}) or {}).get("rows", []):
        if r.get("status") != "done" or str(r.get("sport", "")).lower() != "ride" or str(r.get("date", "")) > today.isoformat():
            continue
        st = {u.strip(): v.strip() for v, u in (p.split("|", 1) for p in str(r.get("stats") or "").split(";") if "|" in p)}
        try:
            out.append({"name": r.get("name"), "date": r["date"], "mi": float(st["mi"].replace(",", "")), "mph": float(st["mph"]),
                        "ft": st.get("ft climbed", "")})
        except (KeyError, ValueError):
            continue
    return max(out, key=lambda x: x["mi"]) if out else None


def ride_rows(today, race, inp, rule, root):
    """finish_est and finish_cut rows for one ride with a time limit: riding time on a flat course from FTP, the same power
    model as the triathlon bike leg, calm and with wind. Stops are not in it; the margin is the time left for them.
    [] without a distance in miles, a finish cutoff or the ride numbers in the rule."""
    rr = rule.get("ride") or {}
    mi = re.search(r"([\d.]+)\s*mi\b", str(race.get("distance") or ""))
    cuts = [m for leg, m in cutoffs(race) if leg == "finish"]
    if not (mi and cuts and rr.get("share_of_ftp")):
        return []
    miles = float(mi.group(1))
    calm, mph = bike_min(inp["ftp"], inp["wlb"], miles * MI, rr["share_of_ftp"])
    wind = calm * rule["wind_bike"]
    cut, sp = cuts[-1], cuts[-1] - wind
    rid, ref = race.get("race_id"), ride_ref(today, root)
    est = {"kind": "finish_est", "sport": "ride", "race_id": rid, "race": race.get("name"), "date": race["date"],
           "days": (dt.date.fromisoformat(race["date"]) - today).days,
           "calm": hm(calm), "wind": hm(wind), "calm_min": round(calm, 1), "wind_min": round(wind, 1),
           "lo_label": "calm day, riding", "hi_label": "with wind",
           "miles": miles, "mph": round(mph, 1), "mph_wind": round(miles / (wind / 60), 1), "need_mph": round(miles / (cut / 60), 1),
           "ftp_w": round(inp["ftp"]), "ftp_date": inp["ftp_date"], "share_pct": round(rr["share_of_ftp"] * 100),
           "basis": "Estimated: flat course power model from the newest FTP test, riding time only; a model, not a goal",
           **({"ref": ref["name"], "ref_date": ref["date"], "ref_mph": ref["mph"], "ref_ft": ref["ft"]} if ref else {}),
           **last_cut(cut, sp)}
    return [est, {"kind": "finish_cut", "race_id": rid, "order": 1, "leg": "finish", "cut": hm(cut), "cut_min": cut, **spare(sp), "tightest": True}]


def run_rows(today, race, inp, rule):
    """finish_est and finish_cut rows for one road run with a time limit: his newest 5K carried to the distance by Riegel's
    rule (run_riegel_exponent), fresh legs, one estimate. [] without a distance in miles or km, or a finish cutoff."""
    d = str(race.get("distance") or "")
    mi, km = re.search(r"([\d.]+)\s*mi\b", d), re.search(r"([\d.]+)\s*(?:km|K)\b", d)
    cuts = [m for leg, m in cutoffs(race) if leg == "finish"]
    if not ((mi or km) and cuts):
        return []
    metres = float(mi.group(1)) * MI if mi else float(km.group(1)) * 1000
    miles = metres / MI
    t = run_min(inp["fivek"], metres, rule["run_riegel_exponent"], 1.0)
    cut, sp = cuts[-1], cuts[-1] - t
    rid = race.get("race_id")
    est = {"kind": "finish_est", "sport": "run", "race_id": rid, "race": race.get("name"), "date": race["date"],
           "days": (dt.date.fromisoformat(race["date"]) - today).days,
           "calm": hm(t), "wind": hm(t), "calm_min": round(t, 1), "wind_min": round(t, 1), "lo_label": "from your 5K",
           "miles": round(miles, 1), "pace": mss(t / miles), "need_pace": mss(cut / miles),
           "fivek": mss(inp["fivek"]), "fivek_date": inp["fivek_date"],
           "basis": "Estimated: the newest 5K carried to the distance by Riegel's rule, raced fresh; a model, not a goal",
           **last_cut(cut, sp)}
    return [est, {"kind": "finish_cut", "race_id": rid, "order": 1, "leg": "finish", "cut": hm(cut), "cut_min": cut, **spare(sp), "tightest": True}]


def tri_rows(today, race, inp, rule, root):
    rl = legs(race["distance"])
    rule = tri_rule(rule, rl)
    rid = race.get("race_id")
    e = estimate(inp, rule, rl)
    cuts = margins(race, e)
    wb = e["bike"] + (e["wind"] - e["calm"])
    est = {"kind": "finish_est", "sport": "tri", "race_id": rid, "race": race.get("name"), "date": race["date"],
           "lo_label": "calm day", "hi_label": "with wind",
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
           **(last_cut(cuts[-1][1], cuts[-1][2]) if cuts else {}), **since_block(today, inp, rule, rl, e, root)}
    least = min((c[2] for c in cuts), default=None)
    cut_rows = [{"kind": "finish_cut", "race_id": rid, "order": n, "leg": leg, "cut": hm(m), "cut_min": m, **spare(sp),
                 "tightest": sp == least} for n, (leg, m, sp) in enumerate(cuts, 1)]
    return [est] + cut_rows + [{"kind": "finish_lever", "race_id": rid, **lv} for lv in levers(inp, rule, rl, e, root)]


def main():
    tz = (_load("coach/athlete/profile.json", ROOT, {}) or {}).get("timezone") or "America/New_York"
    from zoneinfo import ZoneInfo
    today = dt.datetime.now(ZoneInfo(tz)).date()
    cj = __import__("coach_json").decode((_load("coach/dashboard/coach.json", ROOT, {}) or {}).get("rows", []))  # words put back (6.193.0)
    print(json.dumps(rows(today, cj), indent=1))


if __name__ == "__main__":
    main()
