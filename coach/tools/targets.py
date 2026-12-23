"""Heart rate zone and FTP targets for every cardio session at every size (the athlete, Dec 10, 2026: "For all cardio exercises or
days, please make sure to include target heart rate zone in addition to effort. And if it's a bike ride, include FTP target.
This should be for all min, plan, and max ever.").

The coach writes only the zone and the share of FTP on a coach/week.json day row; the numbers come from their one home, so a
new FTP test or new zones change every session without rewriting any text:
    hr_zone      "2" or "3-4": the zone(s) of the row's sport in coach/zones.json
    ftp_pct      "56-75": percent of FTP, for a ride (newest coach/benchmarks.json `ftp` result)
    min_hr_zone, min_ftp_pct, min_target_rpe (and max_ ones): only where a size differs, such as a run whose Min is a ride
                 (alt_type bike) and so needs its own FTP share.
Sport of a size: the row's type (run, bike, swim, walk); a race or test reads alt_type, else run; the Min size reads alt_type
when it differs. Swim zones are the run zones minus the run to swim anchor gap (profile hr_anchor, IR-47), said "at the wall"
because wrist HR in the water is unreliable (IR-34): effort leads in the pool. A Peloton ride (Peloton in its title, how or
says) shows the Peloton power zone for the FTP share, never watts, since Peloton output is not set to the Zwift FTP.

Run speed (the athlete, Dec 22, 2026, after asking "idk what speed to go at" for a 5x5 min run threshold: "Can you make sure that kind
of coaching is in the more info always"): every run size also gets "Speed 8:20-8:39/mi (6.9-7.2 mph)", read from the newest
5K result in coach/benchmarks.json through Daniels' VDOT model (TR-70: Daniels and Gilbert 1979 oxygen cost and time to
exhaustion curves; Daniels' Running Formula pace bands): zone 1-2 easy pace (62-70% of VDOT), zone 3 marathon pace
(78-82%), zone 4 threshold pace (84-88%), zone 5 interval pace (95-100%); a zone span such as "3-4" runs from the slower
end of the first to the faster end of the last. Treadmill speed in mph (km/h in metric) is given since most quality runs
are on the treadmill. Not on trail runs (title or how says trail: climbs make pace meaningless, HR leads) or race and test
rows (their own plan). The 5K is not adjusted for treadmill incline (Estimated).

annotate(rows) adds min_tgt, plan_tgt, max_tgt (like "Effort 2-3 · Zone 2 (HR 120-135) · Power 92-124 W (56-75% FTP)") to the coach.json
day rows (build_dashboard.py); the page shows the picked size's line (sizes.js). problems(rows) is the guard key_check.py runs:
from TARGET_FROM every run, ride, swim, walk, race or test size with minutes needs an effort and a zone, every ride size an
FTP share, and the steps never repeat them (no watts, % FTP, RPE, HR or zone numbers in min_say, plan_say, max_say).

CLI: python3 coach/tools/targets.py   prints each session's targets from TARGET_FROM.
"""
import json
import os
import re
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TARGET_FROM = date(2026, 12, 7)  # the week the athlete asked in; earlier weeks keep what they said
CARDIO = ("run", "bike", "swim", "walk", "race", "test")
SIZES = (("fallback", "fallback_minutes", "Min", "min_"), ("nominal", "minutes", "Plan", ""), ("upper", "upper_minutes", "Max", "max_"))
SAY = {"fallback": "min_say", "nominal": "plan_say", "upper": "max_say"}
TGT = {"fallback": "min_tgt", "nominal": "plan_tgt", "upper": "max_tgt"}
# Peloton power zones are the Coggan power levels on Peloton's own FTP (Allen and Coggan 2010, TR-60): upper bound in % FTP
PELOTON_PZ = ((1, 55), (2, 75), (3, 90), (4, 105), (5, 120), (6, 150), (7, 999))
ZONE = re.compile(r"^\s*([1-5])(?:\s*(?:-|to)\s*([1-5]))?\s*$")
PCT = re.compile(r"^\s*(\d{2,3})(?:\s*(?:-|to)\s*(\d{2,3}))?\s*$")
PELOTON = re.compile(r"peloton", re.I)
# the steps (min_say, plan_say, max_say) never repeat what the Target lines say (the athlete, Dec 10, 2026: "Check redundancy in plan"):
# no watts, % FTP, RPE or HR numbers; a step at the session's target reads "at target". Rules in how ("a rep past HR 160 ends
# the set") stay, since they say what to do, not where to ride.
# a step names its own minutes: "Cool down 5 min", never "easy to 50 min", which meant easy until the session total (the athlete, Dec
# 10, 2026: "what is meant by easy to 65min??", then "Why not just cool down and time")
TO_TOTAL = re.compile(r"\b(?:easy|cool ?down|jog|spin)\s+to\s+\d+(?::\d\d)?(?:\s*min)?\b", re.I)
REPEAT = re.compile(r"(?<![\d.])\d{2,3}(?:\s*(?:-|to|–)\s*\d{2,3})?\s*W\b|\bRPE\s*\d|\beffort\s*\d|\bHR\s*\d|%\s*(?:of\s*)?FTP|\bzone\s*\d", re.I)


def _load(rel, root):
    try:
        with open(os.path.join(root, rel)) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def zones(root=ROOT):
    """{sport: {zone: (lo, hi)}} from coach/zones.json; swim = run minus the profile's run to swim anchor gap."""
    out = {}
    for r in _load("coach/zones.json", root).get("rows", []):
        if r.get("kind") == "zone":
            out.setdefault(r.get("set"), {})[int(r["zone"])] = (int(r["lo"]), int(r["hi"]))
    anc = _load("coach/athlete/profile.json", root).get("hr_anchor") or {}
    try:
        gap = int(anc["run"]) - int(anc["swim"])
    except (KeyError, TypeError, ValueError):
        gap = 7  # IR-47: swim max HR about 7 bpm under running
    if "run" in out:
        out["swim"] = {z: (max(0, lo - gap) if lo else 0, hi - gap) for z, (lo, hi) in out["run"].items()}
    return out


def ftp(root=ROOT):
    """The newest FTP test result in coach/benchmarks.json, in watts, or None."""
    res = sorted((r.get("date") or "", float(r["value"])) for r in _load("coach/benchmarks.json", root).get("rows", [])
                 if r.get("kind") == "result" and r.get("key") == "ftp" and r.get("value"))
    return res[-1][1] if res else None


def five_k(root=ROOT):
    """The newest 5K result in coach/benchmarks.json, in minutes, or None (lifetime rows are text only and left out)."""
    res = sorted((r.get("date") or "", float(r["value"])) for r in _load("coach/benchmarks.json", root).get("rows", [])
                 if r.get("kind") == "result" and r.get("key") == "5k" and r.get("value") and not r.get("lifetime"))
    return res[-1][1] if res else None


# share of VDOT for each run zone (Daniels' Running Formula: E 59-74%, M 75-84%, T 83-88%, I 95-100% of VO2max; narrowed to
# the middle of each band so the line is a usable target, TR-70)
PACE_SHARE = {1: (0.62, 0.70), 2: (0.62, 0.70), 3: (0.78, 0.82), 4: (0.84, 0.88), 5: (0.95, 1.00)}
TRAIL = re.compile(r"\btrail", re.I)
MILE = 1609.344


def vdot(minutes):
    """Daniels and Gilbert (1979): VO2 cost of the race speed over the share of VO2max held for that time."""
    import math
    v = 5000 / minutes
    cost = -4.60 + 0.182258 * v + 0.000104 * v * v
    share = 0.8 + 0.1894393 * math.exp(-0.012778 * minutes) + 0.2989558 * math.exp(-0.1932605 * minutes)
    return cost / share


def _speed(share, vd):
    """Metres per minute that cost `share` of VDOT (inverse of the oxygen cost curve)."""
    a, b, c = 0.000104, 0.182258, -4.60 - share * vd
    return (-b + (b * b - 4 * a * c) ** 0.5) / (2 * a)


def _mmss(sec):
    sec = int(round(sec))
    return f"{sec // 60}:{sec % 60:02d}"


def speed_text(zone, five_min, metric=False):
    """"8:20-8:39/mi (6.9-7.2 mph)" for a run zone span (a, b) from a 5K time, or "" when either is missing."""
    if not zone or not five_min:
        return ""
    vd = vdot(five_min)
    slow, fast = _speed(PACE_SHARE[zone[0]][0], vd), _speed(PACE_SHARE[zone[1]][1], vd)
    dist, lab, sp = (1000, "/km", "km/h") if metric else (MILE, "/mi", "mph")
    pace = f"{_mmss(dist / fast * 60)}-{_mmss(dist / slow * 60)}{lab}"
    return f"{pace} ({slow * 60 / dist:.1f}-{fast * 60 / dist:.1f} {sp})"


def _metric(root):
    u = _load("coach/athlete/profile.json", root).get("units")
    return str(u or "").lower().startswith("metric")


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def sport(r, size):
    t = r.get("type")
    if t in ("race", "test"):
        t = r.get("alt_type") if r.get("alt_type") in ("run", "bike", "swim", "walk") else "run"
    if size == "fallback" and r.get("alt_type") in ("run", "bike", "swim", "walk"):
        t = r["alt_type"]
    return t


def _field(r, pre, name):
    v = r.get(pre + name) if pre else None
    return v if v not in (None, "") else r.get(name)


def resolve(r, size, zs, ftp_w, five_min=None, metric=False):
    """The targets of one size of a day row: {sport, zone, lo, hi, pct, w, peloton, text} or None for a size with no minutes.
    Missing pieces stay None so the guard can name them."""
    z = next(s for s in SIZES if s[0] == size)
    if _num(r.get(z[1])) <= 0 or r.get("type") not in CARDIO:
        return None
    sp, zt, pt = sport(r, size), _field(r, z[3], "hr_zone"), _field(r, z[3], "ftp_pct")
    # the Min in another sport takes the row's FTP share only when the row itself is a ride
    if size == "fallback" and sp != (sport(r, "nominal")) and not r.get("min_ftp_pct"):
        pt = None
    rpe = _field(r, z[3], "target_rpe")
    out = {"sport": sp, "rpe": str(rpe).strip() if rpe not in (None, "") else None, "zone": None, "lo": None, "hi": None, "pct": None, "w": None, "peloton": False, "text": ""}
    m = ZONE.match(str(zt or ""))
    bands = zs.get(sp) or zs.get("default") or {}
    if m:
        a, b = int(m.group(1)), int(m.group(2) or m.group(1))
        if a in bands and b in bands and a <= b:
            out.update(zone=(a, b), lo=bands[a][0], hi=bands[b][1])
    if sp == "bike":
        p = PCT.match(str(pt or ""))
        if p:
            a, b = int(p.group(1)), int(p.group(2) or p.group(1))
            if a <= b:
                out["pct"] = (a, b)
                out["peloton"] = any(PELOTON.search(str(r.get(f) or "")) for f in ("title", "how", SAY[size]))
                if ftp_w and not out["peloton"]:
                    out["w"] = (round(ftp_w * a / 100), round(ftp_w * b / 100))
    if sp == "run" and r.get("type") == "run" and out["zone"] and not any(TRAIL.search(str(r.get(f) or "")) for f in ("title", "how")):
        out["speed"] = speed_text(out["zone"], five_min, metric)
    out["text"] = text(out)
    return out


def _pz(pct):
    return next(z for z, top in PELOTON_PZ if pct <= top)


def text(t):
    """Three short labelled pieces joined by " · " (the athlete, Dec 10, 2026, drew it: "Target  Effort ___ / Zone __ (HR ___) /
    Speed/Power ___"): "Effort 6-7 · Zone 4 (HR 151-166) · Power 157-165 W (95-100% FTP)"; the page puts each on its own line."""
    bits = []
    if t.get("rpe"):
        bits.append(f"Effort {t['rpe']}")
    if t["zone"]:
        a, b = t["zone"]
        hr = f"HR under {t['hi'] + 1}" if not t["lo"] else f"HR {t['lo']}-{t['hi']}"
        bits.append((f"Zone {a}" if a == b else f"Zone {a}-{b}") + f" ({hr}{' at the wall' if t['sport'] == 'swim' else ''})")
    if t["pct"]:
        a, b = t["pct"]
        pct = f"{a}% FTP" if a == b else f"{a}-{b}% FTP"
        if t["peloton"]:
            za, zb = _pz(a), _pz(b)
            bits.append("Power " + (f"Peloton PZ {za}" if za == zb else f"Peloton PZ {za}-{zb}") + f" ({pct})")
        elif t["w"]:
            wa, wb = t["w"]
            bits.append("Power " + (f"{wa} W" if wa == wb else f"{wa}-{wb} W") + f" ({pct})")
        else:
            bits.append(f"Power {pct}")
    if t.get("speed"):
        bits.append(f"Speed {t['speed']}")
    return " · ".join(bits)


def _day(r):
    try:
        return date.fromisoformat(str(r.get("date"))[:10])
    except ValueError:
        return None


def _in_scope(r):
    d = _day(r)
    return r.get("kind") == "day" and d is not None and d >= TARGET_FROM and r.get("type") in CARDIO


def annotate(rows, root=ROOT):
    """Add min_tgt, plan_tgt and max_tgt to each cardio day row from TARGET_FROM (coach.json; the page reads them)."""
    zs, f, k, m = zones(root), ftp(root), five_k(root), _metric(root)
    for r in rows:
        if not _in_scope(r):
            continue
        for size, *_ in SIZES:
            t = resolve(r, size, zs, f, k, m)
            if t and t["text"]:
                r[TGT[size]] = t["text"]
    return rows


def problems(rows, root=ROOT):
    zs, f = zones(root), ftp(root)
    out = []
    for r in rows:
        if not _in_scope(r):
            continue
        where = f"{r['date']} {r.get('title')!r}"
        for size, _, lab, pre in SIZES:
            t = resolve(r, size, zs, f)
            if not t:
                continue
            if not t["zone"]:
                fld = f"{pre}hr_zone" if pre and t["sport"] != sport(r, "nominal") else "hr_zone"
                out.append(f"{where}: {lab} ({t['sport']}) needs a heart rate zone: {fld} like \"2\" or \"3-4\" (coach/zones.json)")
            if t["sport"] == "bike" and not t["pct"]:
                fld = f"{pre}ftp_pct" if pre and t["sport"] != sport(r, "nominal") else "ftp_pct"
                out.append(f"{where}: {lab} ride needs an FTP target: {fld} like \"56-75\" (percent of FTP)")
            if not t["rpe"]:
                out.append(f"{where}: {lab} needs an effort: target_rpe like \"2-3\" ({pre}target_rpe where this size differs)")
            m = TO_TOTAL.search(str(r.get(SAY[size]) or ""))
            if m:
                out.append(f"{where}: {SAY[size]} says {m.group(0)!r}; name the minutes, like \"Cool down 5 min\" (the athlete, Dec 10, 2026)")
            m = REPEAT.search(str(r.get(SAY[size]) or ""))
            if m:
                out.append(f"{where}: {SAY[size]} repeats the target ({m.group(0)!r}); the Target lines say effort, zone and power, so the steps say \"at target\"")
    return out


def main():
    rows = _load("coach/week.json", ROOT).get("rows", [])
    annotate(rows)
    for r in rows:
        if _in_scope(r):
            print(r["date"], r.get("title"))
            for size, _, lab, _p in SIZES:
                if r.get(TGT[size]):
                    print(f"   {lab}: {r[TGT[size]]}")
    p = problems(_load("coach/week.json", ROOT).get("rows", []))
    print("\n".join(p) if p else "ok")


if __name__ == "__main__":
    main()
