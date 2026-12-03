#!/usr/bin/env python3
"""Fitness and fatigue, done and planned, to the next A race (alpha fitness_load, 6.191.0).

the athlete picked it Dec 2, 2026 ("A and B") from three proposals rendered on the real page, and asked how fitness is worked out
("How do you calculate fitness?"), then said Garmin's load overweights runs ("it over indexes running
compared to biking ... since its higher heart rate"). So every activity is scored on one scale (score): an hour at your
own threshold is 100 in any sport, rides with power by FTP, the rest by heart rate against that sport's threshold.
Fitness is the average daily score over about 6 weeks (an exponentially
weighted average, fitness_days), fatigue the same over a week (fatigue_days), form is fitness minus fatigue (the Banister
model, as TrainingPeaks CTL, ATL and TSB). Rest days count as zero.

The plan line runs the same averages forward: each block in coach/plan.json gives its weekly hours ("5.5 to 7 h/week", the
middle is used; a taper's "85%, then 60%, then 40% of peak volume" takes those shares of the busiest block before it), times
this athlete's own load per hour over the last load_per_hour_weeks weeks. It shows the trend of the plan, not a promise.

    python3 coach/tools/fitness_load.py      print the summary row as JSON
Rows for coach.json come from rows(today, root): kind load_pt (every sample_days days, done and planned) and kind load_sum
(one). Numbers in coach/engine/fitness_load.json. Standard library only.
"""
import csv
import datetime as dt
import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
RULE = "coach/engine/fitness_load.json"


def _load(rel, root, default=None):
    try:
        with open(os.path.join(root, rel)) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


BIKE_WORDS, FOOT_WORDS = ("cycl", "ride", "bik"), ("run", "hik", "walk")


def sport_set(kind):
    """The zones.json set an activity type reads its threshold heart rate from: bike, run (all foot sports) or default."""
    k = str(kind or "").lower()
    return "bike" if any(w in k for w in BIKE_WORDS) else "run" if any(w in k for w in FOOT_WORDS) else "default"


def thresholds(root):
    """{set: threshold heart rate}: the bottom of zone 5 in coach/zones.json, the first beat above threshold (run, bike, default)."""
    out = {}
    for r in (_load("coach/zones.json", root, {}) or {}).get("rows", []):
        if r.get("kind") == "zone" and r.get("zone") == 5 and r.get("lo"):
            out[r["set"]] = float(r["lo"])
    return out


def resting_hr(root, days=28):
    try:
        with open(os.path.join(root, "data/summary.csv")) as fh:
            v = [float(r["resting_hr"]) for r in csv.DictReader(fh) if (r.get("resting_hr") or "").strip()]
    except (OSError, ValueError, KeyError):
        return None
    v = v[-days:]
    return sum(v) / len(v) if v else None


def ftp_on(day, results):
    """The FTP in force on a day: the newest benchmarks.json ftp result on or before it, else the first one."""
    best = None
    for d, w in results:
        if d <= day:
            best = w
    return best if best is not None else (results[0][1] if results else None)


def score(a, ftps, thr, rest):
    """One activity on one scale for every sport (an hour at threshold = 100): rides with normalized power by FTP
    (hours x (NP / FTP)^2 x 100, the TSS formula), everything else by heart rate reserve against the sport's threshold
    heart rate (hours x ((HR - rest) / (threshold - rest))^2 x 100, the same shape). 0 when neither reads."""
    try:
        h = float(a.get("duration_min") or 0) / 60
    except ValueError:
        return 0.0
    st = sport_set(a.get("type"))
    np_, ftp = a.get("norm_power_w"), ftp_on((a.get("local_start") or "")[:10], ftps)
    if st == "bike" and np_ and ftp:
        i = float(np_) / ftp
    else:
        t, hr = thr.get(st) or thr.get("default"), a.get("avg_hr")
        if not (t and hr and rest) or t <= rest:
            return 0.0
        i = max(0.0, (float(hr) - rest) / (t - rest))
    return h * i * i * 100


def daily_load(root):
    """({date: load, all sports}, {date: hours}, {date: load, bike only}) on the one scale (score) from data/activities.csv."""
    ftps = sorted((r["date"], float(r["value"])) for r in (_load("coach/benchmarks.json", root, {}) or {}).get("rows", [])
                  if r.get("kind") == "result" and r.get("key") == "ftp" and r.get("value"))
    thr, rest = thresholds(root), resting_hr(root)
    load, hours, bike = {}, {}, {}
    try:
        with open(os.path.join(root, "data/activities.csv")) as fh:
            for a in csv.DictReader(fh):
                d = (a.get("local_start") or "")[:10]
                if not d:
                    continue
                x = score(a, ftps, thr, rest)
                load[d] = load.get(d, 0.0) + x
                if sport_set(a.get("type")) == "bike":
                    bike[d] = bike.get(d, 0.0) + x
                try:
                    hours[d] = hours.get(d, 0.0) + float(a.get("duration_min") or 0) / 60
                except ValueError:
                    pass
    except OSError:
        pass
    return load, hours, bike


def load_per_hour(load, hours, today, weeks):
    start = (today - dt.timedelta(weeks=weeks)).isoformat()
    lo = sum(v for d, v in load.items() if start <= d < today.isoformat())
    h = sum(v for d, v in hours.items() if start <= d < today.isoformat())
    return lo / h if h > 0 else None


def block_hours(volume):
    """'5.5 to 7 h/week ...' -> 6.25. None when the text names no hours."""
    m = re.search(r"([\d.]+)\s*(?:to|-|–)\s*([\d.]+)\s*h\s*/\s*week", str(volume or ""))
    if m:
        return (float(m.group(1)) + float(m.group(2))) / 2
    m = re.search(r"([\d.]+)\s*h\s*/\s*week", str(volume or ""))
    return float(m.group(1)) if m else None


def taper_shares(volume):
    """'About 85%, then 60%, then 40% of peak volume' -> [0.85, 0.6, 0.4]."""
    return [float(x) / 100 for x in re.findall(r"(\d+)\s*%", str(volume or ""))] if "peak" in str(volume or "").lower() else []


def next_a_race(today, root):
    rows = (_load("coach/races.json", root, {}) or {}).get("rows", [])
    a = [r for r in rows if r.get("kind") == "race" and r.get("priority") == "A" and str(r.get("date", "")) > today.isoformat()]
    return sorted(a, key=lambda r: r["date"])[0] if a else None


def planned_hours(today, race_day, root):
    """{date: planned hours that day} from tomorrow to the day before the race, from the plan.json blocks. Days no block covers get none."""
    blocks = sorted([b for b in (_load("coach/plan.json", root, {}) or {}).get("rows", []) if b.get("kind") == "block"], key=lambda b: b["start"])
    out, peak = {}, 0.0
    for b in blocks:
        s, e = dt.date.fromisoformat(b["start"]), dt.date.fromisoformat(b["end"])
        if s >= race_day:
            break
        h, shares = block_hours(b.get("volume")), taper_shares(b.get("volume"))
        if h:
            peak = max(peak, h)
        d = max(s, today + dt.timedelta(days=1))
        while d <= min(e, race_day - dt.timedelta(days=1)):
            if shares:
                wk = min((d - s).days // 7, len(shares) - 1)
                out[d.isoformat()] = peak * shares[wk] / 7
            elif h:
                out[d.isoformat()] = h / 7
            d += dt.timedelta(days=1)
    return out


def series(load, start, end, fit_days, fat_days):
    """[(date, fitness, fatigue)] for every day from the first activity on, through end."""
    if not load:
        return []
    d, fit, fat, out = dt.date.fromisoformat(min(load)), 0.0, 0.0, []
    while d <= end:
        x = load.get(d.isoformat(), 0.0)
        fit += (x - fit) / fit_days
        fat += (x - fat) / fat_days
        if d >= start:
            out.append((d.isoformat(), fit, fat))
        d += dt.timedelta(days=1)
    return out


def biggest_jump(pts, days):
    """(rise, date) of the largest rise in fitness over `days` days in pts; (0, None) when none."""
    best = (0.0, None)
    for i in range(days, len(pts)):
        r = pts[i][1] - pts[i - days][1]
        if r > best[0]:
            best = (r, pts[i][0])
    return best


def rows(today, root=ROOT):
    rule = _load(RULE, root)
    race = next_a_race(today, root)
    if not rule:
        return []
    load, hours, _bike = daily_load(root)
    lph = load_per_hour(load, hours, today, rule["load_per_hour_weeks"])
    if not load or not lph:
        return []
    race_day = dt.date.fromisoformat(race["date"]) if race else today
    plan = {d: h * lph for d, h in planned_hours(today, race_day, root).items()} if race else {}
    done = {d: v for d, v in load.items() if d <= today.isoformat()}
    hist_from = today - dt.timedelta(days=rule["history_days"])
    pts = series({**done, **plan}, today - dt.timedelta(days=365), race_day, rule["fitness_days"], rule["fatigue_days"])
    if not pts:
        return []
    by = {d: (f, a) for d, f, a in pts}
    past = [p for p in pts if p[0] <= today.isoformat()]
    fut = [p for p in pts if p[0] >= today.isoformat()]
    now = by[today.isoformat()]
    peak = max(past, key=lambda p: p[1])
    out = []
    top_d = max(fut[1:], key=lambda p: p[1])[0] if race and len(fut) > 1 else None
    step = rule["sample_days"]
    keep = [p for i, p in enumerate(pts) if p[0] >= hist_from.isoformat()]
    for i, (d, f, a) in enumerate(keep):
        if i % step == 0 or d == today.isoformat() or i == len(keep) - 1 or d in (peak[0], top_d):
            pt = {"kind": "load_pt", "date": d, "fit": round(f, 1), "fat": round(a, 1), "plan": 1 if d > today.isoformat() else 0}
            out.append(pt)
    jump = biggest_jump(past, rule["jump_days"])
    s = {"kind": "load_sum", "today": today.isoformat(), "fit": round(now[0]), "fat": round(now[1]), "form": round(now[0] - now[1]),
         "peak": round(peak[1]), "peak_date": peak[0], "load_per_h": round(lph), "jump": round(jump[0]), "jump_date": jump[1] or "",
         "fit_days": rule["fitness_days"], "fat_days": rule["fatigue_days"]}
    if race and len(fut) > 1:
        top = max(fut[1:], key=lambda p: p[1])
        rd = by.get(race_day.isoformat()) or fut[-1][1:]
        steep = biggest_jump(fut, rule["jump_days"])
        s.update({"race": race.get("name"), "race_date": race["date"], "plan_peak": round(top[1]), "plan_peak_date": top[0],
                  "race_fit": round(rd[0]), "race_form": round(rd[0] - rd[1]), "plan_jump": round(steep[0])})
    return out + [s]


def main():
    tz = (_load("coach/athlete/profile.json", ROOT, {}) or {}).get("timezone") or "America/New_York"
    from zoneinfo import ZoneInfo
    r = rows(dt.datetime.now(ZoneInfo(tz)).date())
    print(json.dumps([x for x in r if x["kind"] == "load_sum"], indent=1), len(r) - 1, "points")


if __name__ == "__main__":
    main()
