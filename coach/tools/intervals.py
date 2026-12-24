"""Rep by rep read of a run from its pace and HR track (the athlete, Dec 23, 2026, about a 5x5 min run threshold whose laps mixed
reps and jogs: "Analyse by pace and time, you should see 5 min intervals at pace", then "Actually analyze the raw data").

Reads data/work_tracks/<activityId>.csv.gz (scripts/streams.py pull_work: timer seconds, metres, HR, cadence about every
5 s). Speed is smoothed over 60 s; the fast and slow levels are the 85th and 25th percentiles of the run's speed, and a rep is
a stretch above the midpoint of the two lasting at least 3 min (dips under 60 s are joined, so a traffic light or GPS wobble does not split a rep).
Everything between reps is recovery; before the first rep is the warm up, after the last the cool down. Each part gets its
time, distance, pace, average and peak HR, and the HR drift inside each rep (last minute minus first minute).
Works for any run; a steady run with no clear fast level prints one block.
Lap snap (the athlete, Dec 23, 2026: "there is likely a delay in the garmin pace pick up so I think we should add +/-~20 second.
I know i timed each set at 5 min. they should be right on a minute start and stop"): pace lags the real change by some
seconds, so when a lap starts within SNAP_S of a found rep's start (he presses lap as each rep begins), the rep starts at
the lap, and when the rep's length is within SNAP_S of a whole minute it is set to that minute.

Grade-adjusted pace (the athlete, Dec 23, 2026: "lets use this formating for gaging tempo run progress", about a table of Rep,
Pace, Climb, Grade-adjusted, Avg HR (max)): each part's pace turned into its flat equivalent from its net grade, about
3.3% faster per 1% up and 1.8% slower per 1% down (downhill helps less than uphill costs; TR-71 Minetti 2002 energy cost
of running on slopes, factors hand-set, Estimated). `--table` prints the reps as that Markdown table, the format every
tempo, threshold or interval run review uses (RUNBOOK Send 8b).

    python3 coach/tools/intervals.py <activityId> [--metric] [--table]
"""
import argparse
import csv
import gzip
import io
import os
import statistics

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SMOOTH_S = 60  # road runs stop at lights and wobble on GPS; 60 s holds a rep together (tuned on the Dec 23 5x5)
MIN_REP_S = 180
JOIN_GAP_S = 60
MIN_SPLIT = 1.12  # fast level must be at least 12% quicker than slow for reps to exist
MILE = 1609.344
SNAP_S = 40
UP_PER_PCT, DOWN_PER_PCT = 0.033, 0.018


def load(aid, root=ROOT):
    p = os.path.join(root, "data", "work_tracks", f"{aid}.csv.gz")
    with gzip.open(p, "rt") as fh:
        rows = []
        for r in csv.DictReader(io.StringIO(fh.read())):
            rows.append({"t": float(r["t_s"]), "d": float(r["dist_m"]), "hr": float(r["hr"]) if r.get("hr") else None,
                         "el": float(r["elev_m"]) if r.get("elev_m") else None})
    return rows


def smooth_speed(rows):
    """Metres per second over the SMOOTH_S window centred on each row."""
    out, j0, j1 = [], 0, 0
    for i, r in enumerate(rows):
        while rows[j0]["t"] < r["t"] - SMOOTH_S / 2:
            j0 += 1
        while j1 + 1 < len(rows) and rows[j1 + 1]["t"] <= r["t"] + SMOOTH_S / 2:
            j1 += 1
        dt = rows[j1]["t"] - rows[j0]["t"]
        out.append((rows[j1]["d"] - rows[j0]["d"]) / dt if dt > 0 else 0.0)
    return out


def _pct(xs, q):
    s = sorted(xs)
    return s[min(len(s) - 1, int(q * (len(s) - 1)))]


def reps(rows):
    """[(start index, end index)] of the fast stretches."""
    sp = smooth_speed(rows)
    moving = [v for v in sp if v > 0.5]
    if len(moving) < 10:
        return []
    fast, slow = _pct(moving, 0.85), _pct(moving, 0.25)
    if slow <= 0 or fast / slow < MIN_SPLIT:
        return []
    cut = (fast + slow) / 2
    segs, start = [], None
    for i, v in enumerate(sp):
        if v >= cut and start is None:
            start = i
        elif v < cut and start is not None:
            segs.append([start, i - 1])
            start = None
    if start is not None:
        segs.append([start, len(sp) - 1])
    joined = []
    for s in segs:
        if joined and rows[s[0]]["t"] - rows[joined[-1][1]]["t"] <= JOIN_GAP_S:
            joined[-1][1] = s[1]
        else:
            joined.append(s)
    return [(a, b) for a, b in joined if rows[b]["t"] - rows[a]["t"] >= MIN_REP_S]


def part(rows, a, b, label):
    seg = rows[a:b + 1]
    t, d = seg[-1]["t"] - seg[0]["t"], seg[-1]["d"] - seg[0]["d"]
    hrs = [r["hr"] for r in seg if r["hr"]]
    first = [r["hr"] for r in seg if r["hr"] and r["t"] - seg[0]["t"] <= 60]
    last = [r["hr"] for r in seg if r["hr"] and seg[-1]["t"] - r["t"] <= 60]
    els = [r.get("el") for r in seg if r.get("el") is not None]
    gain = loss = None
    if len(els) > 1:  # climb with a 1 m dead band, so sensor noise on the flat adds nothing
        gain = loss = 0.0
        ref = els[0]
        for e in els[1:]:
            if e - ref >= 1:
                gain += e - ref
                ref = e
            elif ref - e >= 1:
                loss += ref - e
                ref = e
    return {"part": label, "secs": t, "gain_m": gain, "loss_m": loss, "metres": d, "pace_s_mi": t / d * MILE if d > 0 else None,
            "hr_avg": round(statistics.mean(hrs)) if hrs else None, "hr_max": round(max(hrs)) if hrs else None,
            "hr_drift": round(statistics.mean(last) - statistics.mean(first)) if first and last else None}


def _at(rows, t):
    return min(range(len(rows)), key=lambda i: abs(rows[i]["t"] - t))


def snap(rows, rs, lap_starts):
    """Move each rep to the lap start that began it and to its whole minute length, when both sit within SNAP_S."""
    out = []
    for a, b in rs:
        t0 = rows[a]["t"]
        near = [s for s in lap_starts or [] if abs(s - t0) <= SNAP_S]
        if near:
            t0 = min(near, key=lambda s: abs(s - t0))
        dur = rows[b]["t"] - t0
        whole = round(dur / 60) * 60
        t1 = t0 + whole if whole and abs(dur - whole) <= SNAP_S else rows[b]["t"]
        out.append((_at(rows, t0), _at(rows, t1)))
    return out


def lap_starts(aid, root=ROOT):
    """Timer seconds at which each lap began, from data/activities/<id>.json, or []."""
    import json
    try:
        with open(os.path.join(root, "data", "activities", f"{aid}.json")) as fh:
            laps = (json.load(fh).get("splits") or {}).get("lapDTOs") or []
    except (OSError, ValueError):
        return []
    out, t = [], 0.0
    for lap in laps:
        out.append(t)
        t += float(lap.get("duration") or 0)
    return out


def read(rows, laps=None):
    rs = snap(rows, reps(rows), laps)
    if not rs:
        return [part(rows, 0, len(rows) - 1, "Whole run")]
    out = []
    if rs[0][0] > 0:
        out.append(part(rows, 0, rs[0][0], "Warm up"))
    for n, (a, b) in enumerate(rs, 1):
        out.append(part(rows, a, b, f"Rep {n}"))
        nxt = rs[n][0] if n < len(rs) else None
        if nxt is not None:
            out.append(part(rows, b, nxt, f"Recovery {n}"))
    if rs[-1][1] < len(rows) - 1:
        out.append(part(rows, rs[-1][1], len(rows) - 1, "Cool down"))
    return out


def gap(p):
    """Flat equivalent pace in s/mi from the part's net grade, or None."""
    if not p.get("pace_s_mi") or p.get("gain_m") is None or not p.get("metres"):
        return None
    g = (p["gain_m"] - p["loss_m"]) / p["metres"] * 100
    return p["pace_s_mi"] * (1 - UP_PER_PCT * g if g >= 0 else 1 + DOWN_PER_PCT * -g)


def _mmss(s):
    s = int(round(s))
    return f"{s // 60}:{s % 60:02d}"


def table(parts, metric=False):
    """The reps as a Markdown table: Rep | Pace | Climb | Grade-adjusted | Avg HR (max)."""
    unit, k, lab, el = (1000, 1 / MILE * 1000, "/km", "m") if metric else (MILE, 1, "/mi", "ft")
    out = ["| Rep | Pace | Climb | Grade-adjusted | Avg HR (max) |", "|---|---|---|---|---|"]
    for p in parts:
        if not p["part"].startswith("Rep"):
            continue
        pace = _mmss(p["pace_s_mi"] * k) + lab if p["pace_s_mi"] else "—"
        if p.get("gain_m") is None:
            climb = "—"
        else:
            f = 1 if metric else 1 / 0.3048
            up, dn = round(p["gain_m"] * f), round(p["loss_m"] * f)
            climb = "flat" if up < 5 and dn < 5 else ", ".join(x for x in (f"up {up} {el}" if up >= 5 else "", f"down {dn} {el}" if dn >= 5 else "") if x)
        g = gap(p)
        gtxt = "~" + _mmss(g * k) if g else "—"
        hr = f"{p['hr_avg']} ({p['hr_max']})" if p.get("hr_avg") else "—"
        out.append(f"| {p['part'][4:]} | {pace} | {climb} | {gtxt} | {hr} |")
    return "\n".join(out)


def fmt(p, metric=False):
    def mmss(s):
        s = int(round(s))
        return f"{s // 60}:{s % 60:02d}"
    pace = ""
    if p["pace_s_mi"]:
        pace = mmss(p["pace_s_mi"] / MILE * 1000) + "/km" if metric else mmss(p["pace_s_mi"]) + "/mi"
    hr = f"HR {p['hr_avg']} (max {p['hr_max']}" + (f", drift {p['hr_drift']:+d})" if p["part"].startswith("Rep") and p["hr_drift"] is not None else ")") if p["hr_avg"] else ""
    climb = ""
    if p.get("gain_m") is not None:
        climb = f", up {p['gain_m']:.0f} m down {p['loss_m']:.0f} m" if metric else f", up {p['gain_m'] / 0.3048:.0f} ft down {p['loss_m'] / 0.3048:.0f} ft"
    return f"{p['part']}: {mmss(p['secs'])}, {pace}, {hr}{climb}"


# Rep lines on Today's done card (the athlete, Dec 23, 2026: "Will you post this kind of table in the read out after? Think it can be
# simplified", then the format "#:## ( #:## )• ### / Raw (grade adj) • heart rate"). build_dashboard.py adds one `rep` row per
# rep of each run done on a tempo, threshold or interval day: line "7:30 (7:33) • 154", flag fast, slow or hot against the
# row's Target (pace band from the newest 5K by HR zone, targets.py; hot = peak HR over the row's hr_cap).
REP_DAYS = ("quality", "hard", "test", "steady")
FAST_SLACK_S, SLOW_SLACK_S = 5, 10


def _band(row, root):
    """(fast, slow) seconds per mile of the row's run Target, or None."""
    import targets
    z = targets.ZONE.match(str(row.get("hr_zone") or ""))
    k = targets.five_k(root)
    if not z or not k:
        return None
    a, b = int(z.group(1)), int(z.group(2) or z.group(1))
    vd = targets.vdot(k)
    return MILE / targets._speed(targets.PACE_SHARE[b][1], vd) * 60, MILE / targets._speed(targets.PACE_SHARE[a][0], vd) * 60


def rep_rows(root=ROOT, since=None):
    """coach.json `rep` rows for runs with reps on tempo, threshold or interval days from `since` (ISO date)."""
    import json
    try:
        with open(os.path.join(root, "coach", "week.json")) as fh:
            week = [r for r in json.load(fh).get("rows", []) if r.get("kind") == "day"]
        with open(os.path.join(root, "data", "activities.csv")) as fh:
            acts = list(csv.DictReader(fh))
        with open(os.path.join(root, "coach", "athlete", "profile.json")) as fh:
            metric = str(json.load(fh).get("units") or "").lower().startswith("metric")
    except (OSError, ValueError):
        return []
    out = []
    for a in acts:
        day, aid = (a.get("local_start") or "")[:10], a.get("activity_id")
        if not day or (since and day < since) or "run" not in (a.get("type") or ""):
            continue
        if not os.path.exists(os.path.join(root, "data", "work_tracks", f"{aid}.csv.gz")):
            continue
        plan = next((r for r in week if r.get("date") == day and r.get("type") == "run" and r.get("intensity") in REP_DAYS), None)
        if not plan:
            continue
        parts = [p for p in read(load(aid, root), lap_starts(aid, root)) if p["part"].startswith("Rep")]
        band, cap = _band(plan, root), plan.get("hr_cap")
        k, lab = (1000 / MILE, "") if metric else (1, "")
        for n, p in enumerate(parts, 1):
            g = gap(p)
            raw = _mmss(p["pace_s_mi"] * k) if p["pace_s_mi"] else "—"
            line = f"{raw} ({_mmss(g * k)})" if g else raw
            if p.get("hr_avg"):
                line += f" • {p['hr_avg']}"
            pace = g or p["pace_s_mi"]
            flag = ""
            if band and pace and pace < band[0] - FAST_SLACK_S:
                flag = "fast"
            elif band and pace and pace > band[1] + SLOW_SLACK_S:
                flag = "slow"
            if cap and p.get("hr_max") and p["hr_max"] > float(cap):
                flag = (flag + " hot").strip()
            out.append({"kind": "rep", "date": day, "order": plan.get("order", 1), "activity_id": aid, "n": n, "line": line,
                        "flag": flag, "hr_max": p.get("hr_max")})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("aid")
    ap.add_argument("--metric", action="store_true")
    ap.add_argument("--table", action="store_true", help="the reps as the review table")
    a = ap.parse_args()
    parts = read(load(a.aid), lap_starts(a.aid))
    if a.table:
        print(table(parts, a.metric))
        return
    for p in parts:
        print(fmt(p, a.metric))


if __name__ == "__main__":
    main()
