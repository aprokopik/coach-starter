"""Compute every number the morning check-in uses and write coach/facts.json.

The model reads facts.json and interprets; it does not derive numbers in prose.
Run from the repo root, after the Garmin pull and before the check-in:
    python3 coach/tools/morning_facts.py            # today, America/New_York
    python3 coach/tools/morning_facts.py --date 2026-10-15   # rebuild a past morning (tests, audits)

Inputs: data/summary.csv, data/body_comp.csv (scale, if present), data/activities.csv, data/status/last_run.json, data/daily/<date>.json,
coach/feel_daily.csv, coach/feel_sessions.csv, coach/week.json, coach/plan.json, coach/races.json,
coach/outcomes.csv (if present), coach/engine/schemas.json, coach/athlete/profile.json.

Sections of facts.json (every number carries its label; a missing value is null, never 0):
  meta        date, generated_at_utc, pull run_at_utc and age, inputs used
  freshness   is the latest night complete, which night it is, weigh-in date, data flags
  night       latest night's metrics against the athlete's own 28-day band (n, mean, sd, z, position)
  night_pattern  the last 3 nights as one SD number each and what they suggest (RULES.md 5, night pattern)
  readiness_level  the one readiness level (primed, ready, ease_off, stressed) from the survey, the watch or both (RULES.md 5, one readiness)
  feel        today's and yesterday's answers (on the 1-5 scale), 14-day means, departures, pain streaks
  yesterday   activities yesterday and so far today, matched to week.json rows, completion class, guardrail
  load        7- and 28-day minutes/km/ascent by discipline; sRPE 7-day; longest run in 30 days and the spike cap
  week        this week's plan vs done, key sessions, planned minutes vs budget
  block       current block, days in, its stated weekly hours vs the budget for the period
  weight      latest, 4- and 7-day rolling means, 21-day slope, plan path, fuel mode today and tomorrow;
              body_comp: scale lean mass and body fat as 14-day means, vs the pre-deficit baseline
  races       upcoming races: days to go, start time (start_time HH:MM local, start_basis posted|expected), forecast, limit, cutoffs and margins; registration: reg_dates within 14 days
              and whether the check-in says each today (coach/tools/race_check.py)
  calibration easy-day RPE vs HR agreement; guardrail retire check
  predictions reconciliation summary from coach/outcomes.csv (7 and 28 days)
  response    observed patterns with counts (easy-day overrun, strength completion)
  goals       weight goal copies that disagree with coach/athlete/profile.json (goal_check.py)
  heartbeat   every feed and scheduled task in coach/ops/data_paths.json: last landing, age, late or not
  steps       the last morning run's RUNBOOK steps record (coach/tools/steps.py) and any required step it missed
  flags       plain-language flags the rules say to act on, each with the rule it comes from
"""
import argparse
import csv
import json
import os
import re
import math
import statistics
import sys
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ROOT = os.getcwd()


# ---------- small helpers ----------


def _band(prof):
    """The easy heart rate target's band in bpm (RULES.md 5a): an average within it either side is on target."""
    b = num((prof.get("easy_hr_guardrail") or {}).get("band"))
    return b if b is not None else 5


def _guard(prof):
    """The easy day heart rate target per discipline: profile hr_anchor, one home since Nov 21, 2026 (hr_anchor.from_profile
    guard); profiles without hr_anchor fall back to easy_hr_guardrail."""
    import hr_anchor  # noqa: E402
    return dict(hr_anchor.from_profile(prof)["guard"])

def read_csv(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))


def read_json(path, default):
    if not os.path.exists(path):
        return default
    with open(path) as fh:
        return json.load(fh)


def num(v):
    if v is None:
        return None
    s = str(v).strip()
    if s == "":
        return None
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)", s)
    if m:
        return (float(m.group(1)) + float(m.group(2))) / 2
    try:
        return float(s)
    except ValueError:
        return None


def r(v, nd=1):
    return None if v is None else round(v, nd)


def d(s):
    return datetime.strptime(str(s)[:10], "%Y-%m-%d").date()


def iso(x):
    return x.strftime("%Y-%m-%d")


def discipline(t):
    t = (t or "").lower()
    if "swim" in t:
        return "swim"
    if any(k in t for k in ("cycl", "ride", "bik", "zwift")):
        return "bike"
    if "run" in t:
        return "run"
    if "strength" in t:
        return "strength"
    if any(k in t for k in ("walk", "hik")):
        return "walk"
    return "other"


def mean_sd(xs):
    xs = [x for x in xs if x is not None]
    n = len(xs)
    if n == 0:
        return None, None, 0
    m = statistics.fmean(xs)
    sd = statistics.stdev(xs) if n > 1 else None
    return m, sd, n


def hms(minutes):
    if minutes is None:
        return None
    m = int(round(minutes))
    return f"{m // 60}:{m % 60:02d}"


def parse_hm(s):
    """'7:15' -> 435 minutes; '8:30' -> 510; '10 h' or '10 hours' -> 600; 'none' -> None."""
    m = re.search(r"(\d{1,2}):(\d{2})", str(s))
    if m:
        return int(m.group(1)) * 60 + int(m.group(2))
    m = re.search(r"(\d{1,2}(?:\.\d)?)\s*(?:h\b|hours?\b|hr\b)", str(s))
    return int(round(float(m.group(1)) * 60)) if m else None


def parse_range_hm(s):
    """'about 7:15 to 8:45 (Estimated...)' -> (435, 525)."""
    ms = re.findall(r"(\d{1,2}):(\d{2})", str(s or ""))
    vals = [int(a) * 60 + int(b) for a, b in ms]
    if not vals:
        return None, None
    return min(vals), max(vals)


def parse_hours_range(text):
    """'6.5 to 8 h/week; ...' -> (6.5, 8.0); '5 to 7 h' -> (5, 7); 'About 85%...' -> (None, None)."""
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*h", str(text or ""))
    if m:
        return float(m.group(1)), float(m.group(2))
    m = re.search(r"(?:about\s*)?(\d+(?:\.\d+)?)\s*h/week", str(text or ""))
    if m:
        return float(m.group(1)), float(m.group(1))
    return None, None


# ---------- loading ----------

def load_all():
    return {
        "summary": read_csv("data/summary.csv"),
        "body_comp": read_csv("data/body_comp.csv"),
        "acts": read_csv("data/activities.csv"),
        "status": read_json("data/status/last_run.json", {}),
        "feel_daily": read_csv("coach/feel_daily.csv"),
        "feel_sessions": read_csv("coach/feel_sessions.csv"),
        "strength_log": read_csv("coach/strength_log.csv"),
        "strength_rows": read_json("coach/strength.json", {"rows": []}).get("rows", []),
        "hume_lean": read_csv("coach/hume_lean.csv"),
        "lift_taps": read_csv("coach/lift_taps.csv"),
        "week": read_json("coach/week.json", {"rows": []}).get("rows", []),
        "plan": read_json("coach/plan.json", {"rows": []}).get("rows", []),
        "races": read_json("coach/races.json", {"rows": []}).get("rows", []),
        "outcomes": read_csv("coach/outcomes.csv"),
        "predictions": read_csv("coach/predictions.csv"),
        "schemas": read_json("coach/engine/schemas.json", {}),
        "profile": read_json("coach/athlete/profile.json", {}),
    }


# ---------- sections ----------

# Garmin daily values that come from the all-day wellness record (user_summary), not the sleep record. They cover
# the night only once the watch has synced past waking (6.3.0, Nov 10, 2026: on Nov 9 the 12:46Z pull had sleep
# complete but wellness only to 1:11 AM, so Body Battery read 40 and resting HR 54 instead of 82 and 52).
WELLNESS_METRICS = ("resting_hr", "body_battery_high", "body_battery_charged")


def _garmin_time(v):
    """A Garmin GMT time ('2026-11-09T06:11:37.634', '2026-11-09T06:11:00.0' or epoch ms) as an aware UTC datetime."""
    if v in (None, ""):
        return None
    try:
        if isinstance(v, (int, float)):
            return datetime.fromtimestamp(v / 1000, tz=timezone.utc)
        return datetime.fromisoformat(str(v)[:19]).replace(tzinfo=timezone.utc)
    except (ValueError, OverflowError, OSError):
        return None


def wellness_sync(daily):
    """When the watch last synced the day's wellness data, and when the athlete woke, from a Garmin daily file.
    Returns (synced_through_utc, wake_utc); either is None when the file does not say."""
    resp = (daily or {}).get("responses") or {}
    us = resp.get("user_summary") or {}
    dto = ((resp.get("sleep") or {}).get("dailySleepDTO")) or {}
    synced = _garmin_time(us.get("lastSyncTimestampGMT")) or _garmin_time(us.get("wellnessEndTimeGmt"))
    wake = _garmin_time(dto.get("sleepEndTimestampGMT"))
    return synced, wake


def section_freshness(today, data):
    st = data["status"]
    run_at = st.get("run_at_utc")
    age_h = None
    if run_at:
        age_h = (datetime.now(timezone.utc) - datetime.strptime(run_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() / 3600
    by_date = {row["date"]: row for row in data["summary"]}
    t = by_date.get(iso(today), {})
    y = by_date.get(iso(today - timedelta(days=1)), {})
    today_sleep = num(t.get("sleep_h")) is not None
    # the daily file says whether Garmin returned a sleep record at all
    daily = read_json(f"data/daily/{iso(today)}.json", {})
    dto = (((daily.get("responses") or {}).get("sleep") or {}).get("dailySleepDTO")) or {}
    sleep_record = bool(dto.get("sleepTimeSeconds"))
    latest_night = None
    for row in reversed(data["summary"]):
        if num(row.get("sleep_h")) is not None:
            latest_night = row["date"]
            break
    weigh_dates = [row["date"] for row in data["summary"] if num(row.get("weight_lb")) is not None]
    flags = []
    # Daily health comes from the Garmin pull, or for athletes without Garmin from the Apple Health
    # Shortcut (scripts/apple_health.py writes source "apple_health" into the same status file).
    # before the first send the status file is empty: the profile's data source says which (A coach for any person)
    apple = st.get("source") == "apple_health" or (not st.get("source") and read_json("coach/athlete/profile.json", {}).get("data_source") == "apple_health")
    if not today_sleep:
        flags.append("Last night's sleep is missing: the iPhone Shortcut has probably not sent it yet (unlocking the phone after waking, or running 'Send health to coach', sends it). Lowers confidence, never readiness."
                     if apple else
                     "Last night's sleep is missing: the watch has probably not synced to Garmin Connect yet (opening the Connect app syncs it). Lowers confidence, never readiness.")
    if age_h is not None and age_h > 6:
        flags.append(f"{'Apple Health send' if apple else 'Garmin pull'} is {age_h:.1f} h old.")
    # Trail detail (scripts/streams.py, Nov 8, 2026): a hilly run whose 5 s stream failed to land is flagged the same day
    bad = sorted(aid for aid, a in (st.get("activities") or {}).items()
                 if isinstance(a, dict) and a.get("stream") and a["stream"] not in ("ok", "kept", "skipped"))
    if bad:
        flags.append(f"Trail detail did not land for {len(bad)} hilly run{'s' if len(bad) > 1 else ''} ({', '.join(bad)}): the trail pace and descent numbers skip {'them' if len(bad) > 1 else 'it'} until the next pull retries.")
    core = ("hrv_overnight_ms", "resting_hr") if apple else ("hrv_overnight_ms", "resting_hr", "body_battery_high")
    core_missing = [k for k in core if num(t.get(k)) is None]
    # Sync check before the night is read (6.3.0): wellness values synced only up to a time before waking are partial.
    synced, wake = (None, None) if apple else wellness_sync(daily)
    partial = []
    if synced and wake and synced < wake:
        partial = [k for k in WELLNESS_METRICS if num(t.get(k)) is not None]
        tz = ZoneInfo((data.get("profile") or {}).get("timezone") or "America/New_York")
        hm = lambda x: x.astimezone(tz).strftime("%-I:%M %p")
        flags.append(f"Garmin had synced the watch only to {hm(synced)}, before waking at {hm(wake)}: Body Battery and resting HR are partial-night values, "
                     "so they are not scored today (classify them partial: lowers confidence, never readiness). Opening the Garmin Connect app syncs the watch; "
                     "a re-pull after that updates the check-in.")
    return {
        "source": "apple_health" if apple else "garmin",
        "pull_run_at_utc": run_at,
        "pull_age_hours": r(age_h, 1),
        "today_sleep_complete": today_sleep,
        "today_sleep_record_from_garmin": sleep_record,
        "today_core_missing": core_missing,
        "wellness_synced_through_utc": synced.strftime("%Y-%m-%dT%H:%M:%SZ") if synced else None,
        "wake_utc": wake.strftime("%Y-%m-%dT%H:%M:%SZ") if wake else None,
        "today_partial": partial,
        "yesterday_complete": num(y.get("sleep_h")) is not None and num(y.get("resting_hr")) is not None,
        "latest_complete_night": latest_night,
        "latest_weigh_in": weigh_dates[-1] if weigh_dates else None,
        "flags": flags,
        "provenance": "Measured",
    }


def band(values_prior, value, n_min, n_pref):
    m, sd, n = mean_sd(values_prior)
    out = {"n": n, "mean": r(m, 1), "sd": r(sd, 1), "value": value, "z": None, "position": None,
           "band_ok": n >= n_min, "band_note": None}
    if n < n_min:
        out["band_note"] = f"only {n} comparable nights (need {n_min}, prefer {n_pref}): qualitative read only"
    elif value is not None and sd:
        z = (value - m) / sd
        out["z"] = r(z, 1)
        out["position"] = "within band" if abs(z) <= 1 else ("above band" if z > 1 else "below band")
    return out


def section_night(today, data, th):
    rows = data["summary"]
    by_date = {row["date"]: row for row in rows}
    night_date = iso(today) if num(by_date.get(iso(today), {}).get("sleep_h")) is not None else None
    if night_date is None:
        for row in reversed(rows):
            if num(row.get("sleep_h")) is not None:
                night_date = row["date"]
                break
    if night_date is None:
        return {"night": None, "note": "no complete night on file"}
    nd = d(night_date)
    window = [row for row in rows if nd - timedelta(days=th["bands_window_days"]) <= d(row["date"]) < nd]
    cur = by_date[night_date]
    metrics = {
        "sleep_h": ("sleep_h", "Sleep hours (Garmin; reads ~30-45 min high)"),
        "sleep_score": ("sleep_score", "Sleep score"),
        "hrv_overnight_ms": ("hrv_overnight_ms", "Overnight HRV ms"),
        "resting_hr": ("resting_hr", "Resting HR"),
        "body_battery_high": ("body_battery_high", "Body Battery high"),
        "body_battery_charged": ("body_battery_charged", "Body Battery charged (day total in summary.csv; not the overnight recharge quoted in check-ins before Oct 19)"),
    }
    out = {"night": night_date, "is_last_night": night_date == iso(today), "window": f"{iso(nd - timedelta(days=th['bands_window_days']))} to {iso(nd - timedelta(days=1))}", "metrics": {}, "provenance": "Measured; bands Calculated"}
    for key, (col, name) in metrics.items():
        vals = [num(row.get(col)) for row in window]
        out["metrics"][key] = {"name": name, **band(vals, num(cur.get(col)), th["bands_min_nights"], th["bands_preferred_nights"])}
    # yesterday's average stress (the day before the night)
    yrow = by_date.get(iso(nd - timedelta(days=1)), {})
    vals = [num(row.get("stress_avg")) for row in rows if nd - timedelta(days=th["bands_window_days"] + 1) <= d(row["date"]) < nd - timedelta(days=1)]
    out["metrics"]["stress_avg_prev_day"] = {"name": "Average stress, previous day", **band(vals, num(yrow.get("stress_avg")), th["bands_min_nights"], th["bands_preferred_nights"])}
    out["hrv_status"] = cur.get("hrv_status") or None
    out["hrv_weekly_ms"] = num(cur.get("hrv_weekly_ms"))
    out["overlap_note"] = "HRV, sleep score and Body Battery overlap; they are one signal read three ways, not three confirmations."
    import alpha  # noqa: E402
    if alpha.on("readiness_score"):  # raw watch values only (the athlete, Nov 21, 2026: "remove the Garmin black box scores")
        for k in VENDOR_SCORES:
            out["metrics"].pop(k, None)
        out["hrv_status"] = None
        out["overlap_note"] = "Raw watch values only (sleep hours, HRV, resting HR); vendor scores are left out (RULES 5, readiness score)."
    return out


# vendor scores the readiness score leaves out everywhere it is on (alpha readiness_score)
VENDOR_SCORES = ("sleep_score", "body_battery_high", "body_battery_charged", "stress_avg_prev_day")
NIGHT_GAUGE = (("sleep_h", 1), ("sleep_score", 1), ("hrv_overnight_ms", 1), ("resting_hr", -1))


def night_value(rows, by_date, night, th):
    """One number for a night: the average of sleep, sleep score, HRV and resting HR (flipped, lower is better) as SD from
    the athlete's own 28 nights before it. Same method as the dashboard's night_gauge and night_week (calc.js)."""
    nd = d(night)
    window = [row for row in rows if nd - timedelta(days=th["bands_window_days"]) <= d(row["date"]) < nd]
    cur = by_date.get(night) or {}
    zs = []
    for col, better in NIGHT_GAUGE:
        m, sd, n = mean_sd([num(row.get(col)) for row in window])
        v = num(cur.get(col))
        if v is None or n < th["bands_min_nights"] or not sd:
            continue
        zs.append(math.floor((v - m) / sd * 10 + 0.5) / 10 * better)  # JS Math.round, as calc.js
    mv = None
    if zs:
        x = sum(zs) / len(zs)
        mv = math.copysign(math.floor(round(abs(x) * 10, 9) + 0.5), x) / 10 + 0.0  # calc.js round(): half away from zero
    return {"date": night, "value": mv, "used": len(zs), "of": len(NIGHT_GAUGE)}


def night_zone(v):
    if v is None:
        return None
    a = abs(v)
    return "normal" if a < 1 else ("1 SD " if a < 2 else "2 SD ") + ("above" if v > 0 else "below")


def section_sleep_week(today, data, prof):
    """The weekly sleep goal (RULES 5 sleep; the athlete, Nov 21, 2026): the 7 night watch average against the profile
    `sleep_goal` hours, and how many nights woke within `wake_within_h` of the week's usual (median) wake time.
    A weekly goal, never a daily gate. Wake times come from the Garmin daily file (local sleep end)."""
    goal = prof.get("sleep_goal") or {}
    want, within = goal.get("weekly_avg_hours"), goal.get("wake_within_h")
    if not want:
        return {"goal": None}
    by = {row["date"]: row for row in data["summary"]}

    def week(end):
        days = [end - timedelta(days=k) for k in range(7)]
        hrs = [num(by.get(iso(x), {}).get("sleep_h")) for x in days]
        hrs = [h for h in hrs if h is not None]
        wakes = []
        for x in days:
            dto = ((read_json(f"data/daily/{iso(x)}.json", {}).get("responses") or {}).get("sleep") or {}).get("dailySleepDTO") or {}
            v = dto.get("sleepEndTimestampLocal")
            if isinstance(v, (int, float)):
                t = datetime.fromtimestamp(v / 1000, tz=timezone.utc)
                wakes.append(t.hour * 60 + t.minute)
        avg = round(sum(hrs) / len(hrs), 2) if len(hrs) >= 4 else None
        usual = sorted(wakes)[len(wakes) // 2] if wakes else None
        near = sum(1 for w in wakes if abs(w - usual) <= within * 60) if wakes and within else None
        return {"nights": len(hrs), "avg_hours": avg, "met": None if avg is None else avg >= want,
                "wake_nights": len(wakes), "usual_wake": None if usual is None else f"{usual // 60}:{usual % 60:02d}",
                "wake_within": near, "wake_met": None if near is None or len(wakes) < 4 else near >= len(wakes) - 1}
    this, last = week(today), week(today - timedelta(days=7))
    return {"goal": want, "wake_within_h": within, "this_week": this, "last_week": last,
            "below_two_weeks": this["met"] is False and last["met"] is False,
            "provenance": "Measured (watch; reads about 30 to 45 min high, IR-12)"}


def sleep_week_flags(f):
    """Sunday review line when the weekly goal is missed two weeks running (RULES 5 sleep). Never a daily gate."""
    sw = f.get("sleep_week") or {}
    if not sw.get("goal") or f["meta"]["weekday"] != "Sunday":
        return []
    out = []
    if sw.get("below_two_weeks"):
        out.append({"rule": "5 sleep goal", "text": f"Sleep under the {sw['goal']} h weekly goal two weeks running ({sw['last_week']['avg_hours']} h, then {sw['this_week']['avg_hours']} h on the watch): protect sleep opportunity this week; name the time trade (goal conflicts, RULES 1a)."})
    if sw.get("this_week", {}).get("wake_met") is False:
        out.append({"rule": "5 sleep goal", "text": f"Wake time strayed more than {sw['wake_within_h']:g} h from the usual {sw['this_week']['usual_wake']} on {sw['this_week']['wake_nights'] - sw['this_week']['wake_within']} nights this week: a steadier wake time is the second sleep goal."})
    return out


def section_night_pattern(today, data, th, night, feel):
    """RULES.md 5, night pattern (the athlete, Nov 15, 2026, "Add it as proposed"): the last 3 nights on the sigma scale and what
    they suggest for today. A suggestion for the coach's call, never the call; the feel, pain and injury rules outrank it."""
    if not night or not night.get("night"):
        return {"nights": [], "suggest": None, "note": "no complete night on file"}
    rows = data["summary"]
    by_date = {row["date"]: row for row in rows}
    nd = d(night["night"])
    k = th["night_pattern_nights"]
    nights = [night_value(rows, by_date, iso(nd - timedelta(days=i)), th) for i in range(k - 1, -1, -1)]
    for x in nights:
        x["zone"] = night_zone(x["value"])
    out = {"nights": nights, "last_night": nights[-1]["date"], "suggest": None, "check_in_agrees": None,
           "provenance": "Calculated from Measured nights"}
    partial = any(((m or {}).get("band_note") or "").startswith("partial night") for m in (night.get("metrics") or {}).values())
    last = nights[-1]["value"]
    if partial or last is None:
        out["note"] = "last night is partial or has no band: no pattern read"
        return out
    low = th["night_pattern_low_sd"]
    run = 0
    for x in reversed(nights):
        if x["value"] is None or x["value"] > low:
            break
        run += 1
    t = feel.get("today")
    dep = feel.get("today_departure") or {}
    agrees = None
    if t:
        agrees = bool(feel.get("energy_or_legs_at_or_below_2") or any(v <= -th["feel_departure_points"] for v in dep.values()))
    out["check_in_agrees"] = agrees
    out["low_run"] = run
    if run >= th["night_pattern_yellow_low_nights"]:
        out["suggest"], out["why"] = "yellow", f"{run} low nights in a row"
    elif last <= th["night_pattern_well_low_sd"] and agrees:
        out["suggest"], out["why"] = "yellow", "last night 2 SD below and the check-in agrees"
    elif run >= th["night_pattern_easier_low_nights"] or last <= th["night_pattern_well_low_sd"]:
        out["suggest"] = "easier_size"
        out["why"] = f"{run} low nights in a row" if run >= th["night_pattern_easier_low_nights"] else ("last night 2 SD below; no check-in yet" if agrees is None else "last night 2 SD below; the check-in does not agree")
    elif last >= th["night_pattern_good_sd"] and run == 0:
        out["suggest"], out["why"] = "room_to_push", "last night 1 SD or more on the good side"
    else:
        out["suggest"], out["why"] = "as_planned", "last night within the usual range or one low night"
    return out


LEVEL_SIZE = {"primed": "upper", "ready": "nominal", "ease_off": "fallback", "stressed": "rest"}


def section_readiness_level(th, pain, night_pattern, feel):
    """RULES.md 5, one readiness (the athlete, Nov 18, 2026: "There should only be one indication of readiness that either comes
    from just the watch, just the survey, or both combined"; Primed rule A "three nights at or above normal"). One table for
    the level, read by the morning run and written to the dashboard as the same thresholds, so a survey that lands after
    the call moves the one level by the same rules. Pain and feel outrank the nights; illness and injury stay the coach's."""
    t = feel.get("today")
    nights = [x.get("value") for x in (night_pattern.get("nights") or [])]
    watch = bool(nights) and nights[-1] is not None and not night_pattern.get("note")
    survey = bool(t)
    based = "both" if survey and watch else "survey" if survey else "watch" if watch else "none"
    out = {"level": None, "size": None, "based_on": based, "why": "no survey and no complete night yet",
           "provenance": "Calculated from Reported feel and Measured nights"}
    if based == "none":
        return out
    p = (t or {}).get("pain") or 0
    k = th["primed_good_nights"]
    good_nights = watch and len(nights) >= k and all(v is not None and v >= th["primed_night_min_sd"] for v in nights[-k:])
    fresh = bool(feel.get("energy_and_legs_at_or_above_4"))
    if survey and p >= pain["stop"]:
        lv, why = "stressed", "pain at stop"
    elif watch and (night_pattern.get("low_run") or 0) >= th["stressed_low_nights"]:
        lv, why = "stressed", f"{night_pattern['low_run']} low nights in a row"
    elif survey and p >= pain["hurts"]:
        lv, why = "ease_off", "pain at hurts"
    elif survey and feel.get("energy_or_legs_at_or_below_2"):
        lv, why = "ease_off", "energy or legs at 2 or below"
    elif survey and feel.get("two_mornings_low"):
        lv, why = "ease_off", "two mornings in a row a full point under your usual"
    elif watch and night_pattern.get("suggest") == "yellow":
        lv, why = "ease_off", night_pattern.get("why") or "low nights"
    elif survey and feel.get("today_feel_low"):
        lv, why = "ready", "this morning's feel a full point under your usual holds Primed back"
    elif based == "both" and good_nights and fresh:
        lv, why = "primed", f"{k} nights at or above normal and energy and legs at 4 or above"
    elif based == "watch" and good_nights:
        lv, why = "primed", f"{k} nights at or above normal (no survey yet)"
    elif based == "survey" and (feel.get("fresh_mornings_in_a_row") or 0) >= th["primed_fresh_mornings"]:
        lv, why = "primed", f"{th['primed_fresh_mornings']} mornings in a row with energy and legs at 4 or above"
    else:
        lv, why = "ready", "nothing unusual"
    out.update(level=lv, size=LEVEL_SIZE[lv], why=why)
    return out


def section_readiness_score(today, data, th, night, feel):
    """RULES 5, Readiness score (the athlete, Nov 21, 2026; alpha readiness_score): one weighted score in standard deviations
    from the survey and raw watch values only (HRV, resting HR, total sleep, yesterday's heart rate load), each against
    the person's own history; coach/tools/readiness.py holds the arithmetic, schemas.json the weights and cutoffs."""
    import readiness  # noqa: E402
    nd = (night or {}).get("night")
    watch = readiness.watch_inputs(data["summary"], data["acts"], data["profile"], th, nd) if nd else {}
    is_last = bool(nd) and nd == iso(today)
    inputs = dict(watch) if is_last else {}  # an old night is not today's watch read
    if feel.get("today") and feel.get("today_feel_sd") is not None:
        inputs["survey"] = feel["today_feel_sd"]
    sc = readiness.score(inputs, th)
    pain = (data["schemas"].get("feel") or {}).get("pain") or {}
    lv, why = readiness.level(sc and sc["score"], th, feel.get("today"), pain)
    survey = "survey" in inputs
    watch_in = any(k in inputs for k in ("hrv", "rhr", "sleep", "load"))
    return {"night": nd, "watch_night_is_today": is_last, "watch": watch, **(sc or {"score": None, "inputs": []}),
            "level": lv, "size": LEVEL_SIZE.get(lv), "why": why,
            "based_on": "both" if survey and watch_in else "survey" if survey else "watch" if watch_in else "none",
            "cutoffs": {k: th[k] for k in ("readiness_primed_above", "readiness_ease_off_below", "readiness_stressed_below")},
            "provenance": "Calculated from Reported feel and Measured watch values; weights and cutoffs are conventions (RULES 5)"}


def to5(v, scale):
    if v is None:
        return None
    if str(scale).strip() in ("", "10"):
        return round(1 + (v - 1) * 4 / 9, 1)
    return v


def section_feel(today, data, th):
    rows = []
    for row in data["feel_daily"]:
        if not (row.get("date") or "").strip():
            continue
        sc = (row.get("scale") or "").strip() or "10"
        rows.append({
            "date": row["date"], "scale": sc,
            "sleep_q": to5(num(row.get("sleep_q")), sc), "energy": to5(num(row.get("energy")), sc),
            "legs": to5(num(row.get("legs")), sc), "stress": to5(num(row.get("stress")), sc),
            "pain": num(row.get("pain")), "pain_site": (row.get("pain_site") or "").strip(),
        })
    rows.sort(key=lambda x: x["date"])
    by = {x["date"]: x for x in rows}
    t = by.get(iso(today))
    y = by.get(iso(today - timedelta(days=1)))
    ref_start = today - timedelta(days=th["feel_reference_days"])
    ref = [x for x in rows if ref_start <= d(x["date"]) < today]
    means = {k: r(mean_sd([x[k] for x in ref])[0], 1) for k in ("sleep_q", "energy", "legs", "stress")}
    n_ref = len(ref)

    def departure(day):
        if not day:
            return None
        out = {}
        for k in ("sleep_q", "energy", "legs"):
            if day.get(k) is not None and means.get(k) is not None:
                out[k] = r(day[k] - means[k], 1)
        return out

    # two mornings in a row a full point or more below the 14-day mean (any of sleep, energy, legs)
    two_low = False
    if t and y:
        for k in ("sleep_q", "energy", "legs"):
            dt, dy = departure(t).get(k), departure(y).get(k)
            if dt is not None and dy is not None and dt <= -th["feel_departure_points"] and dy <= -th["feel_departure_points"]:
                two_low = True
    # pain streaks by site: consecutive mornings ending today (or yesterday if today not answered) with pain > 0
    streak_end = today if t else today - timedelta(days=1)
    streak = 0
    sites = set()
    cur = streak_end
    while True:
        x = by.get(iso(cur))
        if not x or x.get("pain") is None or x["pain"] <= 0:
            break
        streak += 1
        for s in (x.get("pain_site") or "").split(";"):
            if s.strip():
                sites.add(s.strip())
        cur -= timedelta(days=1)
    # tendon pain (RULES 5a, pain monitoring model, library IR-45; the athlete, Nov 21, 2026): when every site in the streak is
    # a tendon site, the counts give way to two checks: pain back to the usual level the next morning (this morning's
    # pain no higher than the morning before) and the weekly trend not rising (last 7 mornings vs the 7 before)
    sch_feel = (data.get("schemas") or {}).get("feel") or {}
    tendon = set(sch_feel.get("tendon_sites") or [])
    tm = None
    if streak and sites and tendon and sites <= tendon:
        def pain_on(x):
            row = by.get(iso(x))
            return None if not row else row.get("pain")
        now, before = pain_on(streak_end), pain_on(streak_end - timedelta(days=1))
        wk = [pain_on(streak_end - timedelta(days=k)) for k in range(7)]
        prev = [pain_on(streak_end - timedelta(days=k)) for k in range(7, 14)]
        wk, prev = [v for v in wk if v is not None], [v for v in prev if v is not None]
        wk_mean = sum(wk) / len(wk) if wk else None
        prev_mean = sum(prev) / len(prev) if prev else None
        settled = before is None or (now is not None and now <= before)
        # the weekly check starts once the pain has lasted a week: before that the prior week is pain free, so any new
        # episode would read as rising and the next-morning check is the one that applies
        rising = streak >= 7 and wk_mean is not None and prev_mean is not None and wk_mean > prev_mean
        improving = wk_mean is not None and prev_mean is not None and wk_mean < prev_mean
        stop = (now or 0) >= (sch_feel.get("pain") or {}).get("stop", 6)
        tm = {"sites": sorted(sites), "settled_next_morning": settled, "week_rising": rising,
              "week_mean": None if wk_mean is None else round(wk_mean, 1), "prior_week_mean": None if prev_mean is None else round(prev_mean, 1),
              "improving": improving, "within_model": settled and not rising and not stop}
    # mornings in a row, ending today, with energy and legs both at the strong-day mark (RULES 5, one readiness: Primed without a watch)
    fresh = 0
    cur = today
    while True:
        x = by.get(iso(cur))
        if not x or (x.get("energy") or 0) < th["feel_strong_day_at_or_above"] or (x.get("legs") or 0) < th["feel_strong_day_at_or_above"]:
            break
        fresh += 1
        cur -= timedelta(days=1)
    # this morning's feel against the mornings before, as the dashboard meter (ready.js feelCtx z): the mean of sleep,
    # energy, legs and 6 - stress, over a spread never under a full point (answers move in whole steps; 6.153.1)
    def score(x):
        v = [x.get(k) for k in ("sleep_q", "energy", "legs")] + [None if x.get("stress") is None else 6 - x["stress"]]
        v = [a for a in v if a is not None]
        return sum(v) / len(v) if v else None
    feel_z = None
    sc = [score(x) for x in ref]
    sc = [a for a in sc if a is not None]
    if t and score(t) is not None and len(sc) >= th["feel_meter_min_mornings"]:
        m, sd, _ = mean_sd(sc)
        feel_z = round((score(t) - m) / max(sd or 0, th["feel_departure_points"]), 1)
    missing_today = t is None
    unanswered_days = 0
    cur = today
    while cur > today - timedelta(days=30):
        if by.get(iso(cur)):
            break
        unanswered_days += 1
        cur -= timedelta(days=1)
    return {
        "scale": "1 to 5 (older 1-10 answers rescaled)",
        "today": t, "yesterday": y,
        "today_missing": missing_today,
        "days_since_last_answer": unanswered_days,
        "ever_answered": bool(by),  # false on a new coach: "30 days since the last" would be a wrong fact
        "reference_days": th["feel_reference_days"], "reference_n": n_ref, "reference_means": means,
        "today_departure": departure(t), "yesterday_departure": departure(y),
        "two_mornings_low": two_low,
        "today_feel_sd": feel_z, "today_feel_low": feel_z is not None and feel_z <= -1,
        "energy_or_legs_at_or_below_2": bool(t and ((t.get("energy") or 9) <= th["feel_fallback_at_or_below"] or (t.get("legs") or 9) <= th["feel_fallback_at_or_below"])),
        "energy_and_legs_at_or_above_4": bool(t and (t.get("energy") or 0) >= th["feel_strong_day_at_or_above"] and (t.get("legs") or 0) >= th["feel_strong_day_at_or_above"]),
        "fresh_mornings_in_a_row": fresh,
        "stress_at_or_above_4": bool(t and (t.get("stress") or 0) >= th["stress_trim_at_or_above"]),
        "pain_streak_mornings": streak, "pain_streak_sites": sorted(sites), "pain_streak_ends": iso(streak_end) if streak else None,
        "tendon_pain": tm,
        "provenance": "Reported",
    }


def activity_rows(data, day):
    out = []
    for a in data["acts"]:
        if (a.get("local_start") or "")[:10] != iso(day):
            continue
        out.append({
            "activity_id": a.get("activity_id"), "start": a.get("local_start"), "type": a.get("type"),
            "discipline": discipline(a.get("type")), "name": a.get("name"),
            "minutes": r(num(a.get("duration_min")), 1), "moving_min": r(num(a.get("moving_min")), 1),
            "distance_mi": r(num(a.get("distance_mi")), 2), "ascent_ft": r(num(a.get("ascent_ft")), 0),
            "avg_hr": num(a.get("avg_hr")), "max_hr": num(a.get("max_hr")),
            "avg_power_w": num(a.get("avg_power_w")), "norm_power_w": num(a.get("norm_power_w")),
            "te_aerobic": num(a.get("training_effect_aerobic")), "training_load": num(a.get("training_load")),
        })
    return out


def plan_rows(data, day):
    return sorted([x for x in data["week"] if x.get("kind") == "day" and x.get("date") == iso(day)], key=lambda x: x.get("order", 1))


def classify(row, acts, feel_rpe=None):
    """Completion class for one plan row against the day's activities (same discipline, or alt_type = fallback)."""
    if row is None:
        return "unknown", None
    typ = row.get("type")
    if typ == "rest":
        training = [a for a in acts if a["discipline"] not in ("walk", "other")]
        return ("rest", None) if not training else ("over", training[0])
    same = [a for a in acts if a["discipline"] == typ]
    if typ == "race" and not same:
        # a race is whatever sport it was run in (a past 50K and a past trail race were trail_running; 6.6.0)
        same = [a for a in acts if a["discipline"] not in ("walk", "other")]
        if same:
            return "nominal", same[0]
    alt = [a for a in acts if row.get("alt_type") and a["discipline"] == row.get("alt_type")]
    if typ in ("strength", "test") and not same:
        return "none", None  # strength is rarely recorded by the watch; the dashboard's manual log is the source
    if not same and alt:
        return "fallback", alt[0]
    if not same:
        return "none", None
    a = same[0]
    mins = sum(x["minutes"] or 0 for x in same)
    nominal, upper, fb = num(row.get("minutes")), num(row.get("upper_minutes")), num(row.get("fallback_minutes"))
    if upper and mins > upper * 1.10:
        return "over", a
    if feel_rpe is not None and row.get("intensity") == "easy" and feel_rpe >= 5:
        return "over", a
    # Max only when there was a real Max and the session went past Plan, nearer Max than Plan (the athlete, Dec 14, 2026: Max equal
    # to Plan had scored Plan sessions as Max; picked C "Coach writes a real Max")
    if upper and nominal and upper > nominal and mins > nominal and mins >= max(upper * 0.90, (nominal + upper) / 2):
        return "upper", a
    if fb and nominal and mins < min(fb, nominal) * 0.9 and mins <= fb * 1.1:
        return "fallback", a
    if nominal and mins < nominal * 0.75:
        return "fallback", a
    return "nominal", a


# Push contract B "Longer not harder" (CURRENT-STATE, Nov 9, 2026): on gate days up to 20 min easy spin or walk after
# an easy run. Such a spin is part of the run's plan, not an unplanned session (audit Nov 9: it read as unplanned).
ADDON_SPIN_MAX_MIN = 22  # the contract's 20 min plus 10% watch slack


def post_run_addons(rows, matched, acts, used):
    """Ids of short rides that start after a planned run that was done the same day."""
    runs_done = [m for row, m in zip(rows, matched) if row.get("type") == "run" and m.get("activity_id")]
    if not runs_done:
        return set()
    by_id = {a["activity_id"]: a for a in acts}
    first_run_start = min(str(by_id[m["activity_id"]].get("start") or "") for m in runs_done if m["activity_id"] in by_id)
    return {a["activity_id"] for a in acts
            if a["activity_id"] not in used and a["discipline"] == "bike" and (a.get("minutes") or 0) <= ADDON_SPIN_MAX_MIN
            and str(a.get("start") or "") > first_run_start}


def section_yesterday(today, data, prof, th):
    y = today - timedelta(days=1)
    rpe_by_id = {}
    for s in data["feel_sessions"]:
        aid = (s.get("activity_id") or "").strip()
        if aid:
            rpe_by_id[aid] = s
    out = {}
    for label, day in (("yesterday", y), ("today", today)):
        acts = activity_rows(data, day)
        rows = plan_rows(data, day)
        for a in acts:
            s = rpe_by_id.get(str(a["activity_id"]))
            a["reported"] = {"rpe": num(s.get("rpe")), "vs_plan": s.get("vs_plan"), "pain": num(s.get("pain")), "pain_site": s.get("pain_site"), "fuel": s.get("fuel")} if s else None
            g = _guard(prof).get(a["discipline"])
            a["guardrail"] = g
            a["above_guardrail"] = bool(g and a.get("avg_hr") and a["avg_hr"] > g + _band(prof))
        matched = []
        used = set()
        for row in rows:
            rpe = None
            for a in acts:
                if a["discipline"] == row.get("type") and a.get("reported"):
                    rpe = a["reported"]["rpe"]
            cls, act = classify(row, [a for a in acts if a["activity_id"] not in used], rpe)
            if act:
                used.add(act["activity_id"])
            matched.append({"planned": {k: row.get(k) for k in ("type", "title", "minutes", "upper_minutes", "fallback_minutes", "alt_type", "intensity", "key", "pillar")},
                            "completion": cls, "activity_id": act["activity_id"] if act else None,
                            "minutes_vs_nominal_pct": r((act["minutes"] / num(row.get("minutes")) - 1) * 100, 0) if act and num(row.get("minutes")) else None,
                            "easy_but_hard": bool(act and row.get("intensity") == "easy" and ((act.get("above_guardrail")) or (act.get("reported") and (act["reported"]["rpe"] or 0) >= th["easy_session_hard_rpe"])))})
        addon = post_run_addons(rows, matched, acts, used)
        unplanned = [a for a in acts if a["activity_id"] not in used and a["discipline"] not in ("walk",) and a["activity_id"] not in addon]
        out[label] = {"date": iso(day), "activities": acts, "plan": matched, "unplanned": unplanned, "addon": [a for a in acts if a["activity_id"] in addon],
                      "already_trained": bool([a for a in acts if a["discipline"] not in ("walk", "other")]) if label == "today" else None,
                      "long_session_fuel_ask": [a["activity_id"] for a in acts if (a["minutes"] or 0) >= th["long_session_fuel_ask_min"] and not (a.get("reported") or {}).get("fuel")]}
    out["provenance"] = "Measured (activities), Reported (RPE), Calculated (classes)"
    return out


def section_load(today, data, th):
    acts = data["acts"]

    def window(days):
        start = today - timedelta(days=days)
        return [a for a in acts if start <= d(a["local_start"][:10]) < today]

    def totals(ws):
        t = {}
        for a in ws:
            k = discipline(a.get("type"))
            e = t.setdefault(k, {"sessions": 0, "minutes": 0.0, "miles": 0.0, "ascent_ft": 0.0})
            e["sessions"] += 1
            e["minutes"] += num(a.get("duration_min")) or 0
            e["miles"] += num(a.get("distance_mi")) or 0
            e["ascent_ft"] += num(a.get("ascent_ft")) or 0
        for e in t.values():
            e["minutes"], e["miles"], e["ascent_ft"] = r(e["minutes"], 0), r(e["miles"], 1), r(e["ascent_ft"], 0)
        return t

    w7, w28 = window(7), window(28)
    train7 = sum(num(a.get("duration_min")) or 0 for a in w7 if discipline(a.get("type")) not in ("walk", "other"))
    train28 = sum(num(a.get("duration_min")) or 0 for a in w28 if discipline(a.get("type")) not in ("walk", "other"))
    # sRPE, last 7 days
    srpe = [s for s in data["feel_sessions"] if today - timedelta(days=7) <= d(s["date"]) < today and num(s.get("srpe_load")) is not None]
    rated_ids = {(s.get("activity_id") or "").strip() for s in data["feel_sessions"]}
    unrated = [a["activity_id"] for a in w7 if discipline(a.get("type")) not in ("walk", "other") and a["activity_id"] not in rated_ids]
    # longest run in the prior N days and the spike cap
    runs = [a for a in acts if discipline(a.get("type")) == "run" and today - timedelta(days=th["single_run_lookback_days"]) <= d(a["local_start"][:10]) < today]
    longest = max(runs, key=lambda a: num(a.get("duration_min")) or 0, default=None)
    cap = None
    if longest:
        cap = {"date": longest["local_start"][:10], "minutes": r(num(longest.get("duration_min")), 0), "miles": r(num(longest.get("distance_mi")), 2),
               "next_run_cap_minutes": r((num(longest.get("duration_min")) or 0) * (1 + th["single_run_spike_pct"] / 100), 0),
               "next_run_cap_miles": r((num(longest.get("distance_mi")) or 0) * (1 + th["single_run_spike_pct"] / 100), 2),
               "rule": f"single-run spike rule: next run within ~{th['single_run_spike_pct']}% of the longest in the prior {th['single_run_lookback_days']} days unless a named exception"}
    return {
        "last_7_days": totals(w7), "last_28_days": totals(w28),
        "training_hours_7d_excl_walks": r(train7 / 60, 1), "training_hours_28d_avg_per_week_excl_walks": r(train28 / 60 / 4, 1),
        "srpe_7d": {"load": r(sum(num(s["srpe_load"]) for s in srpe), 0), "rated_sessions": len(srpe), "unrated_activity_ids": unrated},
        "longest_run_30d": cap,
        "provenance": "Measured; totals Calculated; sRPE Reported x minutes",
    }


def budget_for(day, prof):
    b = prof.get("budget_hours", {})
    for p in b.get("periods", []):
        if d(p["start"]) <= day <= d(p["end"]):
            return [p["lo"], p["hi"]], p.get("label")
    return b.get("default"), "default"


def section_week(today, data, prof):
    monday = today - timedelta(days=today.weekday())
    sunday = monday + timedelta(days=6)
    rows = [x for x in data["week"] if x.get("kind") == "day" and monday <= d(x["date"]) <= sunday]
    wk = next((x for x in data["week"] if x.get("kind") == "week" and x.get("week_start") == iso(monday)), None)
    planned = sum(num(x.get("minutes")) or 0 for x in rows if x.get("type") not in ("rest", "walk"))
    done = 0.0
    for a in data["acts"]:
        ad = d(a["local_start"][:10])
        if monday <= ad <= today and discipline(a.get("type")) not in ("walk", "other"):
            done += num(a.get("duration_min")) or 0
    keys = []
    for x in rows:
        if x.get("key"):
            day = d(x["date"])
            acts = activity_rows(data, day)
            cls, _ = classify(x, acts)
            status = "upcoming" if day > today else ("today" if day == today else ("missed" if cls == "none" else cls))
            if x.get("type") in ("strength", "test") and day < today and cls == "none":
                status = "unknown (not recorded by the watch)"
            if x.get("type") == "rest":  # a key rest day is kept when nothing but walking was recorded (KEY-SESSIONS.md)
                trained = [a for a in acts if a["discipline"] not in ("walk", "other")]  # same test classify() uses for rest days
                status = "upcoming" if day > today else ("today" if day == today else ("missed (trained on a key rest day)" if trained else "done (rested)"))
            keys.append({"pillar": x.get("pillar"), "date": x["date"], "title": x.get("title"), "why": x.get("why"), "status": status})
    budget, label = budget_for(today, prof)
    soon = [{"date": x["date"], "type": x.get("type"), "title": x.get("title"), "intensity": x.get("intensity"), "key": bool(x.get("key"))}
            for x in data["week"] if x.get("kind") == "day" and today <= d(x["date"]) <= today + timedelta(days=3)
            and x.get("type") != "rest" and (x.get("key") or x.get("intensity") in ("long", "race", "quality", "hard", "test"))]
    try:  # key-session rules (coach/engine/KEY-SESSIONS.md, Nov 2, 2026); never block the check-in
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import key_check
        key_problems = key_check.problems(data["plan"], data["week"])
    except Exception as e:
        key_problems = [f"key_check.py failed: {e}"]
    return {
        "key_session_problems": key_problems,
        "key_long_or_race_within_3_days": soon,
        "week_start": iso(monday), "label": (wk or {}).get("label"), "focus": (wk or {}).get("focus"),
        "planned_minutes_excl_walks": r(planned, 0), "planned_hours": r(planned / 60, 1),
        "done_minutes_to_date_excl_walks": r(done, 0),
        "budget_hours": budget, "budget_period": label,
        "planned_over_budget": bool(budget and planned / 60 > budget[1]),
        "key_sessions": keys,
        "rows_today": plan_rows(data, today),
        "provenance": "plan.json/week.json (plan); Measured (done)",
    }


def upcoming_over_budget(blocks, today, prof, horizon_days=200):
    """Blocks starting within the horizon whose stated weekly hours top out above the budget for their period."""
    out = []
    for b in blocks:
        if not (today < d(b["start"]) <= today + timedelta(days=horizon_days)):
            continue
        lo, hi = parse_hours_range(b.get("volume"))
        mid = d(b["start"]) + (d(b["end"]) - d(b["start"])) / 2
        budget, label = budget_for(mid, prof)
        if hi is None or not budget:
            continue
        if hi > budget[1] + 0.5:
            out.append({"label": b.get("label"), "name": b.get("name"), "start": b["start"], "stated": [lo, hi], "budget": budget, "budget_period": label,
                        "severity": "clearly over" if (lo or 0) > budget[1] else "top of range over"})
    return out


def section_block(today, data, prof):
    blocks = [x for x in data["plan"] if x.get("kind") == "block"]
    cur = next((b for b in blocks if d(b["start"]) <= today <= d(b["end"])), None)
    if not cur:
        return {"block": None}
    lo, hi = parse_hours_range(cur.get("volume"))
    budget, label = budget_for(today, prof)
    # the budget that applies in the middle of the block, in case the period changes inside it
    mid = d(cur["start"]) + (d(cur["end"]) - d(cur["start"])) / 2
    budget_mid, label_mid = budget_for(mid, prof)
    over = bool(budget_mid and hi is not None and hi > budget_mid[1] + 0.5)
    clearly = bool(budget_mid and lo is not None and lo > budget_mid[1])
    nxt = next((b for b in blocks if d(b["start"]) > today), None)
    return {
        "key": cur.get("key"), "label": cur.get("label"), "name": cur.get("name"), "start": cur["start"], "end": cur["end"],
        "day_of_block": (today - d(cur["start"])).days + 1, "days_left": (d(cur["end"]) - today).days,
        "pillars": [cur.get("pillar_1"), cur.get("pillar_2"), cur.get("pillar_3")],
        "key_session_defaults": [{"pillar": n, "short": cur.get(f"pillar_{n}_short")} for n in (1, 2, 3) if cur.get(f"pillar_{n}")],
        "guide": cur.get("guide"),
        "stated_hours_per_week": [lo, hi], "budget_hours_in_block": budget_mid, "budget_period": label_mid,
        "stated_hours_exceed_budget": over, "stated_hours_clearly_exceed_budget": clearly,
        "energy": cur.get("energy"),
        "next_block": {"label": nxt.get("label"), "start": nxt.get("start"), "stated_hours_per_week": list(parse_hours_range(nxt.get("volume")))} if nxt else None,
        "upcoming_blocks_over_budget": upcoming_over_budget(blocks, today, prof),
        "provenance": "plan.json; budget from athlete/profile.json",
    }


LIFT_GATE = 2  # A plus C blend (the athlete, Nov 11, 2026): deficit days only once 2 lifts are done in the last 7 days


def lift_days(data, start, end):
    """Days with a strength session from any source: the dashboard lift log, a rated strength session, or a watch activity."""
    days = set()
    for x in data.get("strength_log") or []:
        days.add(x.get("date"))
    for s in data.get("feel_sessions") or []:
        if "strength" in (s.get("activity_id") or "").lower() or "strength" in (s.get("activity") or "").lower():
            days.add(s.get("date"))
    for a in data.get("acts") or []:
        if discipline(a.get("type")) == "strength":
            days.add((a.get("local_start") or "")[:10])
    return sorted(x for x in days if x and iso(start) <= x <= iso(end))


MORNING_FOOD_MIN = 90  # sessions this long are not done fasted (research LIBRARY NU-13: fasted only easy and under 60 to 90 min)
MORNING_TIMES = ("morning", "early")
FOOD_HARD = ("quality", "hard", "long", "test", "race")


def morning_food(data, day, first_meal):
    """Should the athlete eat before their usual first meal on this day? Pure; reads week.json rows only.

    Returns {"date", "eat_early", "certain", "sessions", "what"}. eat_early is True when a row that is a race or test,
    a quality or long session (or a key one that is not easy), a lift, or 90 min or longer falls before first_meal (a row `time` of morning or
    early). A qualifying row with no `time` sets eat_early True with certain False: the check-in says "if you do it
    before noon, eat first". Races count as morning unless the row says otherwise.
    """
    rows = [x for x in plan_rows(data, day) if x.get("type") != "rest"]
    hits, unsure, what = [], [], set()
    order = ["carbs with", "40 to 60", "30 to 40"]
    for x in rows:
        kind = x.get("intensity") or ""
        mins = num(x.get("minutes")) or 0
        lift = x.get("type") == "strength"
        big = kind in FOOD_HARD or mins >= MORNING_FOOD_MIN or (x.get("key") and kind not in ("easy", "recovery"))
        if not (big or lift):
            continue
        t = (x.get("time") or "").strip().lower()
        title = x.get("title") or x.get("type") or "session"
        if t in MORNING_TIMES or (not t and kind == "race"):
            hits.append(title)
        elif not t:
            unsure.append(title)
        else:
            continue
        if big:
            what.add("carbs with a little protein 1 to 3 h before, protein and carbs within an hour after")
        if mins >= MORNING_FOOD_MIN or kind in ("long", "race"):
            what.add("40 to 60 g carb per hour from the first 30 min")
        if lift:
            what.add("30 to 40 g protein within 2 h after the lift")
    return {"date": iso(day), "first_meal": first_meal, "eat_early": bool(hits or unsure), "certain": bool(hits),
            "sessions": hits or unsure, "what": sorted(what, key=lambda w: next(i for i, o in enumerate(order) if w.startswith(o)))}


DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def section_week_ahead(today, data, prof):
    """Pencilled weeks (the athlete, Nov 15, 2026): the Sunday check-in sets the coming week and pencils the two after it. On the
    plan check day (profile.json plan_check_day, default Friday) the check-in shows next week's key sessions and asks one
    question about schedule or preference changes, so Sunday writes the week around them."""
    day = ((prof.get("plan_check_day") or {}).get("day") or "Fri")[:3].title()
    if day not in DOW:
        day = "Fri"
    nxt = today + timedelta(days=7 - today.weekday())
    rows = [r for r in data.get("week", []) if r.get("kind") == "day" and nxt <= d(r["date"]) <= nxt + timedelta(days=6)]
    meta = next((r for r in data.get("week", []) if r.get("kind") == "week" and r.get("week_start") == iso(nxt)), None)
    keys = [f"{DOW[d(r['date']).weekday()]} {r.get('title', '')}" for r in sorted(rows, key=lambda r: (r["date"], r.get("order", 0))) if r.get("key")]
    gap = today.weekday() < 6 and not rows  # Sunday pencils next week, so Mon to Sat it must exist before the check day (the athlete, Nov 20, 2026)
    return {"plan_check_day": day, "plan_check_today": DOW[today.weekday()] == day, "next_week": iso(nxt),
            "next_week_missing": gap,
            "next_week_status": (meta or {}).get("status") or ("set" if rows else "not written"), "next_week_keys": keys,
            "rule": "on the plan check day the check-in lists next week's key sessions and asks one question: any schedule or preference changes? The answer edits the pencilled rows the same day and Sunday writes the week around it",
            "provenance": "Calculated from week.json and profile.json plan_check_day"}


def section_morning_food(today, data, prof):
    fm = (prof.get("first_meal") or {}).get("time")
    if not fm:
        return {"applies": False}
    return {"applies": True, "today": morning_food(data, today, fm), "tomorrow": morning_food(data, today + timedelta(days=1), fm),
            "rule": "the usual first meal holds on ordinary days; eat before it only on the days flagged here",
            "provenance": "Calculated from week.json; food amounts Estimated (research LIBRARY NU-13, meal_guide timing)"}


OUTLIER_LB = 2.0         # the athlete, Dec 26, 2026 ("Do it"): a weigh-in this far from its neighbours sits out the means
OUTLIER_SIDE_DAYS = 3    # neighbours = weigh-ins within this many days either side
OUTLIER_MIN_NEIGHBOURS = 2


def outlier_days(pts):
    """Days whose weigh-in is more than OUTLIER_LB from the median of the other weigh-ins within OUTLIER_SIDE_DAYS
    either side (at least OUTLIER_MIN_NEIGHBOURS of them). pts = [(date, lb)]. The reading stays in the data and on
    the chart; it only leaves the means and the slope (a holiday, travel or race-day water swing, Dec 25, 2026)."""
    out = set()
    for dd, w in pts:
        if w is None:
            continue
        nb = [v for d2, v in pts if v is not None and d2 != dd and abs((d2 - dd).days) <= OUTLIER_SIDE_DAYS]
        if len(nb) >= OUTLIER_MIN_NEIGHBOURS and abs(w - statistics.median(nb)) > OUTLIER_LB:
            out.add(dd)
    return out


def section_weight(today, data, prof, th):
    pts = [(d(row["date"]), num(row.get("weight_lb"))) for row in data["summary"] if num(row.get("weight_lb")) is not None and d(row["date"]) <= today]
    if not pts:
        return {"latest": None}
    latest_d, latest = pts[-1]
    skipped = outlier_days(pts)
    raw_pts, pts = pts, [(dd, w) for dd, w in pts if dd not in skipped]
    if not pts:
        pts = raw_pts

    def rolling(days):
        xs = [w for dd, w in pts if latest_d - timedelta(days=days - 1) <= dd <= latest_d]
        return r(statistics.fmean(xs), 1) if xs else None, len(xs)

    r4, n4 = rolling(4)
    r7, n7 = rolling(7)
    # slope over the last 21 days (lb per week), ordinary least squares on day index
    recent = [(dd, w) for dd, w in pts if latest_d - timedelta(days=20) <= dd <= latest_d]
    slope = None
    if len(recent) >= 5:
        xs = [(dd - recent[0][0]).days for dd, _ in recent]
        ys = [w for _, w in recent]
        mx, my = statistics.fmean(xs), statistics.fmean(ys)
        sxx = sum((x - mx) ** 2 for x in xs)
        slope = r(sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx * 7, 2) if sxx else None
    # plan path: linear between the plan.json weight points around today
    path = sorted([(d(x["date"]), x) for x in data["plan"] if x.get("kind") == "weight"], key=lambda t: t[0])
    plan_mid = None
    for (d0, a), (d1, b) in zip(path, path[1:]):
        if d0 <= today <= d1:
            f = (today - d0).days / max((d1 - d0).days, 1)
            plan_mid = {"lo": r(a["lo"] + (b["lo"] - a["lo"]) * f, 1), "mid": r(a["mid"] + (b["mid"] - a["mid"]) * f, 1), "hi": r(a["hi"] + (b["hi"] - a["hi"]) * f, 1)}
            break
    # fuel mode today and tomorrow: shortest covering period wins; key/quality/long/test/race today or tomorrow means maintenance
    def fuel_mode(day):
        periods = [x for x in data["plan"] if x.get("kind") == "fuel" and d(x["start"]) <= day <= d(x["end"])]
        if not periods:
            return "unknown", None
        p = min(periods, key=lambda x: (d(x["end"]) - d(x["start"])).days)
        mode = p.get("mode")
        reason = p.get("label")
        for dd in (day, day + timedelta(days=1)):
            for row in plan_rows(data, dd):
                if row.get("key") or row.get("intensity") in ("quality", "hard", "long", "test", "race"):
                    if mode != "maintenance":
                        return "maintenance", f"{p.get('label')} period, but a {row.get('intensity')} session on {iso(dd)} means maintenance"
        if mode == "deficit":
            lifts = lift_days(data, day - timedelta(days=7), day - timedelta(days=1))
            if len(lifts) < LIFT_GATE:
                return "maintenance", f"{p.get('label')} period, but only {len(lifts)} of {LIFT_GATE} lifts in the 7 days before {iso(day)}: lift first, then the deficit day unlocks"
        return mode, reason

    tm, tr = fuel_mode(today)
    nm, nr = fuel_mode(today + timedelta(days=1))
    return {
        "latest": {"date": iso(latest_d), "lb": latest, "days_ago": (today - latest_d).days},
        "rolling_4d": {"lb": r4, "n": n4}, "rolling_7d": {"lb": r7, "n": n7},
        "slope_lb_per_week_21d": slope, "slope_n": len(recent),
        "outliers_skipped": [iso(dd) for dd in sorted(skipped) if latest_d - timedelta(days=27) <= dd],
        "plan_path_today": plan_mid,
        "target": {"lo": prof.get("weight", {}).get("target_lo"), "hi": prof.get("weight", {}).get("target_hi"), "by": prof.get("weight", {}).get("target_by")},
        "fuel_mode_today": {"mode": tm, "reason": tr}, "fuel_mode_tomorrow": {"mode": nm, "reason": nr},
        "rule": "one weigh-in never changes intake; act when the 4-day and 7-day means agree for about a week; a weigh-in more than 2 lb from its neighbours (3 days either side) sits out the means and slope",
        "provenance": "Measured (scale); means and slope Calculated; plan path Estimated",
    }


LEAN_DROP_FLAG_LB = 2.0  # CURRENT-STATE "Body composition" row (Oct 24, 2026)
BASELINE_DAYS = 10       # weigh-ins in the days just before a deficit season starts


def deficit_seasons(plan):
    """Deficit fuel periods merged when less than 15 days apart: [(start, end)]."""
    rows = sorted((d(x["start"]), d(x["end"])) for x in plan if x.get("kind") == "fuel" and x.get("mode") in ("deficit", "recovery_deficit"))
    out = []
    for a, b in rows:
        if out and (a - out[-1][1]).days < 15:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


HUME_CONFIRM_DAYS = 7  # a Hume screenshot counts as confirmation for a week


def _hume_month(rows, today, bmean):
    """The monthly Hume read for the lean guard (Nov 21, 2026): the mean of the newest screenshot's day and up to two
    days before it, within `HUME_MONTH_DAYS`, as a percent of the pre-deficit baseline."""
    rec = sorted((dd, v) for dd, v in rows if today - timedelta(days=HUME_MONTH_DAYS) <= dd)
    if not rec or not bmean:
        return {"month_change_pct": None, "month_latest": None}
    end = rec[-1][0]
    last = [v for dd, v in rec if end - timedelta(days=2) <= dd]
    return {"month_change_pct": r((statistics.fmean(last) - bmean) / bmean * 100, 1), "month_latest": iso(end)}


def hume_lean_check(today, data, baseline):
    """Hume app Lean Mass (screenshots, coach/hume_lean.csv) against its own pre-deficit baseline.

    the athlete, Nov 12, 2026 ("Calculated, confirmed by Hume"): calculated lean flags a possible drop daily; the guard acts
    only when Hume's own Lean Mass, which is steadier, is down too. Hume lean excludes bone, so it is only ever
    compared with its own baseline, never with calculated lean."""
    rows = [(d(x["date"]), num(x.get("hume_lean_lb"))) for x in data.get("hume_lean") or [] if x.get("date") and num(x.get("hume_lean_lb")) is not None]
    rows = [(dd, v) for dd, v in rows if dd <= today]
    if not rows or not baseline:
        return None
    w0, w1 = d(baseline["window"][0]), d(baseline["window"][1])
    base = [v for dd, v in rows if w0 <= dd <= w1]
    recent = [(dd, v) for dd, v in rows if today - timedelta(days=HUME_CONFIRM_DAYS - 1) <= dd]
    bmean = r(statistics.fmean(base), 1) if len(base) >= 4 else None
    if bmean is None:
        return {"baseline_lb": None, "baseline_n": len(base), "latest": None, "change": None}
    if not recent:
        return {"baseline_lb": bmean, "baseline_n": len(base), "latest": None, "change": None, **_hume_month(rows, today, bmean)}
    last = sorted(recent)[-3:]
    m = statistics.fmean(v for _, v in last)
    return {"baseline_lb": bmean, "baseline_n": len(base), "latest": {"date": iso(last[-1][0]), "lb": last[-1][1]},
            "recent_mean_lb": r(m, 1), "recent_n": len(last), "change": r(m - bmean, 1), **_hume_month(rows, today, bmean)}


def section_body_comp(today, data):
    pts = [(d(x["date"]), x) for x in data["body_comp"] if x.get("date") and d(x["date"]) <= today]
    if not pts:
        return {"latest": None, "note": "No scale weigh-ins yet (data/body_comp.csv, from the iPhone Shortcut)."}
    by_day = {}
    for dd, x in sorted(pts, key=lambda t: t[1]["measured_at"]):
        by_day.setdefault(dd, x)  # the day's first weigh-in
    # Hume does not write lean mass to Apple Health (the athlete, Oct 29, 2026): derive it as
    # weight x (1 - body fat %) when the row has both, labelled Calculated.
    lean_calc = False
    for dd, x in list(by_day.items()):
        w, f = num(x.get("weight_lb")), num(x.get("body_fat_pct"))
        if num(x.get("lean_lb")) is None and w is not None and f is not None:
            by_day[dd] = dict(x, lean_lb=round(w * (1 - f / 100), 1))
            lean_calc = True
    days = sorted(by_day)
    skipped = outlier_days([(dd, num(by_day[dd].get("weight_lb"))) for dd in days])

    def mean(field, lo, hi):
        xs = [num(by_day[dd].get(field)) for dd in days if lo <= dd <= hi and dd not in skipped]
        xs = [v for v in xs if v is not None]
        return {"mean": r(statistics.fmean(xs), 1) if xs else None, "n": len(xs)}

    def change(a, b):
        return r(a["mean"] - b["mean"], 1) if a["mean"] is not None and b["mean"] is not None and a["n"] >= 4 and b["n"] >= 4 else None

    now = (today - timedelta(days=13), today)
    prev = (today - timedelta(days=27), today - timedelta(days=14))
    lean, lean_p = mean("lean_lb", *now), mean("lean_lb", *prev)
    fat, fat_p = mean("body_fat_pct", *now), mean("body_fat_pct", *prev)
    last = by_day[days[-1]]
    baseline = None
    for s0, s1 in deficit_seasons(data["plan"]):
        if s0 - timedelta(days=BASELINE_DAYS) <= today <= s1 + timedelta(days=28):
            win = (s0 - timedelta(days=BASELINE_DAYS), s0 - timedelta(days=1))
            bl = mean("lean_lb", *win)
            baseline = {"season": [iso(s0), iso(s1)], "window": [iso(win[0]), iso(win[1])], "lean_lb": bl,
                        "lean_change_now": change(lean, bl) if today > s0 else None}
            break
    return {
        "latest": {"date": iso(days[-1]), "days_ago": (today - days[-1]).days, "weight_lb": num(last.get("weight_lb")),
                   "body_fat_pct": num(last.get("body_fat_pct")), "lean_lb": num(last.get("lean_lb")), "source": last.get("source") or None},
        "weigh_ins_28d": len([dd for dd in days if dd >= prev[0]]),
        "outliers_skipped": [iso(dd) for dd in sorted(skipped) if dd >= prev[0]],
        "lean_lb_14d": lean, "lean_lb_prev_14d": lean_p, "lean_change_14d": change(lean, lean_p),
        "body_fat_pct_14d": fat, "body_fat_pct_prev_14d": fat_p, "body_fat_change_14d": change(fat, fat_p),
        "deficit_baseline": baseline,
        "hume_lean": hume_lean_check(today, data, baseline),
        "rule": "trend only: never comment on one reading; compare 14-day means (4+ weigh-ins each), leaving out a day whose weight is more than 2 lb from its neighbours (outliers_skipped); water shifts after races, long sessions, salt and alcohol move BIA numbers for days",
        "lean_source": "Calculated: weight x (1 - body fat %); Hume does not write lean mass to Apple Health" if lean_calc else "Measured",
        "provenance": "Measured (Hume BIA scale via Apple Health): weight and body fat; lean mass Calculated as weight x (1 - body fat) because Hume does not send it (body_comp.csv lean_basis); means and changes Calculated. Body fat from BIA can be 3 to 5 points off a lab scan for one person; the trend is what counts",
    }


def section_races(today, data):
    out = []
    for x in data["races"]:
        if x.get("kind") != "race" or not x.get("date"):
            continue
        rd = d(x["date"])
        days = (rd - today).days
        # The date decides what is upcoming, not today's status: a race marked done later must still
        # count as upcoming when an earlier morning is rebuilt (--date), or audits and tests drift.
        if days < 0 or days > 400:
            continue
        lo, hi = parse_range_hm(x.get("forecast"))
        limit_min = parse_hm(x.get("limit")) if x.get("limit") else None
        cut = []
        for part in (x.get("cutoffs") or "").split(";"):
            if "|" in part:
                seg, t = part.split("|", 1)
                cut.append({"segment": seg.strip(), "cutoff": t.strip(), "minutes": parse_hm(t)})
        margin = None
        if limit_min and lo is not None:
            margin = {"best_case": hms(limit_min - lo), "worst_case": hms(limit_min - hi), "thin": (limit_min - hi) < 60}
        out.append({"race_id": x.get("race_id"), "name": x.get("name"), "date": x["date"], "days_to_go": days, "status": x.get("status"), "priority": x.get("priority"),
                    "forecast": x.get("forecast"), "forecast_minutes": [lo, hi], "limit": x.get("limit"), "limit_minutes": limit_min, "cutoffs": cut, "cutoffs_src": x.get("cutoffs_src"),
                    "margin_overall": margin, "within_3_days": days <= 3,
                    "start_time": x.get("start_time"), "start_basis": x.get("start_basis"), "start_note": x.get("start_note")})
    try:  # gaps against coach/race_template.json (Nov 2, 2026); never block the check-in
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import race_check
        tpl = race_check.template()
        for o in out:
            race = next(x for x in data["races"] if x.get("kind") == "race" and x.get("race_id") == o["race_id"])
            o["missing"] = race_check.missing(race, data["races"], today, tpl)
    except Exception as e:
        for o in out:
            o["missing_error"] = f"race_check.py failed: {e}"
    out.sort(key=lambda z: z["days_to_go"])
    try:
        shared = race_check.shared_page_status(data["races"])
    except Exception as e:
        shared = f"check failed: {e}"
    reg, reg_error = [], None
    try:  # registration watch (Nov 5, 2026): every reg_dates entry within 14 days, and whether the check-in says it today
        for item in race_check.registration_due(data["races"], today):
            reg.append(dict(item, said_today=race_check.says_today(item, today), line=race_check.registration_line(item)))
    except Exception as e:  # never block the check-in
        reg_error = f"race_check.py failed: {e}"
    return {"upcoming": out[:6], "shared_page": shared, "registration": reg, "registration_error": reg_error,
            "provenance": "races.json; forecasts Estimated; margins Calculated; missing = gaps against coach/race_template.json, fill them this run; shared_page = the shared Race Season page vs races.json (RUNBOOK Publish step 5); registration = reg_dates within 14 days (posted or expected), said_today per race_check.says_today"}


def section_calibration(today, data, prof, th):
    """Easy-day RPE vs HR agreement over 28 days, per discipline, for the guardrail retire check."""
    acts = {a["activity_id"]: a for a in data["acts"]}
    pairs = []
    for s in data["feel_sessions"]:
        aid = (s.get("activity_id") or "").strip()
        a = acts.get(aid)
        if not a or num(s.get("rpe")) is None or not (today - timedelta(days=28) <= d(s["date"]) < today):
            continue
        disc = discipline(a.get("type"))
        g = _guard(prof).get(disc)
        if not g:
            continue
        rpe = num(s.get("rpe"))
        hr = num(a.get("avg_hr"))
        pairs.append({"date": s["date"], "discipline": disc, "rpe": rpe, "avg_hr": hr, "guardrail": g,
                      "agree": (rpe <= 3 and hr is not None and hr <= g + _band(prof)) or (rpe >= 4 and hr is not None and hr > g + _band(prof))})
    easy = [p for p in pairs if p["rpe"] <= 3]
    n = len(easy)
    agree = sum(1 for p in easy if p["agree"])
    return {"pairs": pairs, "easy_sessions_rated": n, "easy_under_guardrail": agree,
            "guardrail_retire_candidate": n >= th["profile_fact_min_observations"] and agree == n,
            "note": "retire or move a guardrail when enough easy-rated sessions sit under it (RULES 5a)", "provenance": "Reported RPE vs Measured HR"}


EASY_HR_MOVE_BPM = 3  # the calculated easy heart rate is offered at a block review when it differs this much (RULES 5a)
EASY_HR_REVIEW_DAYS = 7  # offered in the last week of a block


def section_easy_hr(today, prof, block):
    """The easy heart rate in use (profile hr_anchor) against the calculated one (hr_anchor.calculated: 85% of threshold HR
    from a test, swim = run minus 7, drift check). It moves only at a block review, with the athlete's yes."""
    import hr_anchor  # noqa: E402
    cur = hr_anchor.from_profile(prof, today)
    calc = hr_anchor.calculated(prof, ROOT, today)
    use = {k: cur[k] for k in ("run", "bike", "swim")}
    diff = {k: calc[k] - use[k] for k in use if calc.get(k) is not None}
    review = bool(block and block.get("days_left") is not None and block["days_left"] <= EASY_HR_REVIEW_DAYS)
    move = {k: v for k, v in diff.items() if abs(v) >= EASY_HR_MOVE_BPM}
    return {"in_use": use, "calculated": {k: calc.get(k) for k in use}, "basis": calc.get("basis"), "drift": calc.get("drift"),
            "differs": move, "offer_at_review": review and bool(move),
            "provenance": "profile.json hr_anchor vs coach/tools/hr_anchor.py calculated (RULES 5a)"}


def section_predictions(today, data):
    rows = [x for x in data["outcomes"] if x.get("date")]

    def summarise(days):
        w = [x for x in rows if today - timedelta(days=days) <= d(x["date"]) < today]
        n = len(w)
        if not n:
            return {"n": 0}
        matches = sum(1 for x in w if (x.get("match") or "").lower() == "yes")
        over = sum(1 for x in w if x.get("actual_completion") == "over")
        none = sum(1 for x in w if x.get("actual_completion") == "none")
        deltas = [num(x.get("rpe_delta")) for x in w if num(x.get("rpe_delta")) is not None]
        return {"n": n, "completion_match_rate": r(matches / n, 2), "over_rate": r(over / n, 2), "none_rate": r(none / n, 2),
                "mean_rpe_delta": r(statistics.fmean(deltas), 1) if deltas else None}

    pending = [x["date"] for x in data["predictions"] if x.get("date") and d(x["date"]) < today and not any(o.get("date") == x["date"] for o in rows)]
    return {"last_7_days": summarise(7), "last_28_days": summarise(28), "unscored_predictions": pending,
            "last": rows[-1] if rows else None, "provenance": "Calculated from coach/outcomes.csv (run coach/tools/reconcile.py first)"}


def section_response(today, data, th):
    """Observed patterns with counts. Facts graduate to athlete/RESPONSE-PROFILE.md once they reach the minimum count."""
    # easy-day overrun: planned easy rows in the last 28 days with a matching activity
    over = tot = 0
    examples = []
    for row in data["week"]:
        if row.get("kind") != "day" or row.get("intensity") != "easy" or not (today - timedelta(days=28) <= d(row["date"]) < today):
            continue
        acts = activity_rows(data, d(row["date"]))
        cls, act = classify(row, acts)
        if cls in ("none", "unknown", "rest"):
            continue
        tot += 1
        pct = (act["minutes"] / num(row.get("minutes")) - 1) * 100 if act and num(row.get("minutes")) else None
        hard = act and act.get("avg_hr") and row.get("type") in ("run", "bike") and act["avg_hr"] > {"run": 150, "bike": 135}.get(row["type"], 999)
        if cls == "over" or (pct is not None and pct > 25) or hard:
            over += 1
            examples.append({"date": row["date"], "type": row["type"], "planned_min": row.get("minutes"), "done_min": act["minutes"] if act else None, "pct_over": r(pct, 0), "avg_hr": act.get("avg_hr") if act else None})
    # strength completion: planned strength rows vs logged manual- sessions
    planned_s = [row for row in data["week"] if row.get("kind") == "day" and row.get("type") == "strength" and today - timedelta(days=28) <= d(row["date"]) < today]
    logged_s = {s["date"] for s in data["feel_sessions"] if "strength" in (s.get("activity_id") or "").lower() or "strength" in (s.get("activity") or "").lower()}
    done_s = sum(1 for row in planned_s if row["date"] in logged_s)
    return {
        "easy_day_overrun": {"n_easy_days_matched": tot, "overrun": over, "rate": r(over / tot, 2) if tot else None, "examples": examples[-6:],
                              "graduates_at_n": th["profile_fact_min_observations"]},
        "strength": {"planned_28d": len(planned_s), "logged_28d": done_s, "rate": r(done_s / len(planned_s), 2) if planned_s else None,
                     "note": "strength is logged on the dashboard as manual-<date>-strength; the watch does not record it"},
        "provenance": "Calculated over the last 28 days",
    }


# ---------- heartbeat (Nov 3, 2026) ----------

def _hb_last(root, ev):
    """The newest value of one evidence source in coach/ops/data_paths.json, as a string, or None."""
    path = os.path.join(root, ev["file"])
    if not os.path.exists(path):
        return None
    kind = ev["kind"]
    try:
        if kind == "json_field":
            with open(path) as fh:
                return json.load(fh).get(ev["field"])
        if kind == "json_rows_max":
            with open(path) as fh:
                rows = json.load(fh).get("rows", [])
            where = ev.get("where") or {}
            vals = [str(x[ev["field"]]) for x in rows if isinstance(x, dict) and x.get(ev["field"])
                    and all(x.get(k) == v for k, v in where.items())]
            return max(vals) if vals else None
        if kind == "csv_max":
            with open(path, newline="") as fh:
                vals = [row.get(ev["column"]) for row in csv.DictReader(fh)]
            vals = [v for v in vals if v]
            return max(vals) if vals else None
        if kind == "text_date":
            with open(path) as fh:
                for line in fh:
                    if line.startswith(ev["prefix"]):
                        m = re.search(r"\d{4}-\d{2}-\d{2}", line)
                        return m.group(0) if m else None
            return None
    except (OSError, ValueError, KeyError, TypeError):  # a missing or unreadable feed file reads as no date: the heartbeat calls it late
        return None
    return None


def section_heartbeat(today, root=None, now_utc=None):
    """Last landing of every feed and task in coach/ops/data_paths.json against its expected cadence.

    A value newer than `today` (rebuilding a past morning) is never late. Garmin lateness under 26 h is
    left to freshness, which flags a pull older than 6 h."""
    root = root or ROOT
    spec = read_json(os.path.join(root, "coach/ops/data_paths.json"), {})
    now_utc = now_utc or datetime.now(timezone.utc)
    if today < now_utc.date() - timedelta(days=1):  # a rebuild: judge as of that day's evening
        now_utc = datetime(today.year, today.month, today.day, 23, 59, tzinfo=timezone.utc)
    out, late = [], []
    # A coach that just started: a task that has not had time for its first run is not late yet.
    began = None
    for m in read_json(os.path.join(root, "coach/plan.json"), {}).get("rows", []):
        if m.get("kind") == "meta" and m.get("season_start"):
            try:
                began = d(m["season_start"][:10])
            except (KeyError, ValueError, TypeError):
                pass
    for p in spec.get("paths", []):
        last = _hb_last(root, p["evidence"])
        row = {"id": p["id"], "what": p["what"], "cadence": p.get("cadence"), "last": last,
               "age_hours": None, "age_days": None, "late": None, "alert": bool(p.get("alert"))}
        if last:
            try:
                if "T" in last:
                    dt = datetime.fromisoformat(last.replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    row["age_hours"] = r((now_utc - dt).total_seconds() / 3600, 1)
                    row["age_days"] = (today - dt.date()).days
                else:
                    row["age_days"] = (today - d(last[:10])).days
                    row["age_hours"] = row["age_days"] * 24
            except ValueError:
                row["error"] = f"unreadable value {last!r}"
        if p.get("alert"):
            if last is None:
                allow = p.get("max_age_days") or -(-(p.get("max_age_hours") or 24) // 24)
                row["late"] = not (began and (today - began).days <= allow)
                if not row["late"]:
                    row["first_run_due_by"] = (began + timedelta(days=allow)).isoformat()
            elif p.get("max_age_hours") is not None and row["age_hours"] is not None:
                row["late"] = row["age_hours"] > p["max_age_hours"]
            elif p.get("max_age_days") is not None and row["age_days"] is not None:
                row["late"] = row["age_days"] > p["max_age_days"]
            if row["late"]:
                late.append(p["id"])
                row["fallback"] = p.get("fallback")
        out.append(row)
    return {"sources": out, "late": late,
            "provenance": "coach/ops/data_paths.json evidence files; ages Calculated; a feed the athlete fills by hand (alert false) is shown, never flagged"}


def heartbeat_flags(f):
    """One data-quality flag per late feed or task; Garmin is left to freshness when it already flags."""
    out = []
    fr = f.get("freshness") or {}
    for src in (f.get("heartbeat") or {}).get("sources", []):
        if not src.get("late"):
            continue
        if src["id"] == "garmin" and fr.get("flags"):
            continue
        seen = f"last seen {src['last']}" if src.get("last") else "never seen"
        age = f", {src['age_days']} d ago" if src.get("age_days") is not None else ""
        out.append({"rule": "data quality (heartbeat)", "text": f"{src['what']}: {seen}{age}, expected {src['cadence']}. Say it in the check-in's last line. Fallback: {src.get('fallback')}."})
    return out


def goal_flags(f):
    """One flag per copy of a goal that disagrees with its home (coach/tools/goal_check.py; the athlete, Nov 12, 2026)."""
    g = f.get("goals") or {}
    h = g.get("home") or {}
    return [{"rule": "data quality (two sources)", "text": f"{m['where']} says \"{m['says']}\", but the home ({h.get('file')}) says {h.get('lo'):g} to {h.get('hi'):g} lb by {h.get('by')}. Follow the home; name both places on the check-in's last line."}
            for m in g.get("mismatches", [])]


def steps_flags(f):
    """One flag when the last morning run left required RUNBOOK steps unaccounted for (coach/tools/steps.py, 6.28.0)."""
    st = f.get("steps") or {}
    if not st.get("missing"):
        return []
    names = "; ".join(f"{m['id']} {m['what']}" for m in st["missing"])
    return [{"rule": "data quality (steps)", "text": f"The {st['last_run']} run did not record: {names}. Say it in the check-in's last line, and do those steps today if they still matter."}]


def registration_flags(f):
    """One flag per race whose registration line the check-in carries today (race_check.says_today): 14 and 7 days out,
    the day before and the day itself; a planned race also every Sunday in the window, every morning of the last 3 days,
    and every Sunday while its registration is open and not done. An unreadable reg_dates entry is fixed, not said."""
    rc = f.get("races") or {}
    if rc.get("registration_error"):
        return [{"rule": "data quality", "text": f"Registration watch failed ({rc['registration_error']}). Say it in the check-in's last line."}]
    out, by_race = [], {}
    for x in rc.get("registration") or []:
        if not x.get("said_today"):
            continue
        if x.get("error"):
            out.append({"rule": "registration watch (format)", "text": x["line"]})
        else:
            by_race.setdefault(x.get("race_id"), []).append(x["line"])
    out += [{"rule": "registration watch", "text": " ".join(lines) + " Say it in one line of the check-in; when the athlete says the registration is done, mark the race registered in coach/races.json."}
            for lines in by_race.values()]
    return out


LIFT_DROP_PCT = 5.0       # lean guard, primary: a lift's estimated 1RM this far under its pre-deficit best (the athlete, Nov 21, 2026)
LIFT_DROP_SESSIONS = 2    # ... on this many sessions in a row of that lift
HUME_DROP_PCT = 2.0       # lean guard, secondary: Hume's own Lean Mass this far under its pre-deficit baseline
HUME_MONTH_DAYS = 35      # a monthly Hume screenshot counts for this long


def e1rm(load, reps):
    """Estimated one-rep max, Epley: load x (1 + reps / 30). Only for loaded sets of 1 to 15 reps."""
    return load * (1 + reps / 30) if load and load > 0 and reps and 1 <= reps <= 15 else None


def ramp_days(rows):
    """Upper ramp phases (the athlete, Dec 11, 2026, option C "Ramp into heavy days"): a lift_phase `ranges` row sets lighter, higher
    rep ranges on purpose, so the lean mass guard skips those lifts' sessions inside it (a planned lighter load is not a
    strength drop). Returns (start, end, exercise ids) per phase."""
    out = []
    for p in rows:
        rg = p.get("ranges") if p.get("kind") == "lift_phase" else None
        if isinstance(rg, dict) and p.get("start") and p.get("end"):
            out.append((p["start"], p["end"], {k for day in rg.values() if isinstance(day, dict) for k in day}))
    return out


def strength_guard(today, data):
    """Lean mass guard, primary signal (CURRENT-STATE Body composition; the athlete, Nov 21, 2026, rules audit, library NU-28,
    TR-36): in a deficit, strength holding is the sign muscle is holding; a home BIA scale's lean number moves with water
    and glycogen. For each loaded lift in coach/strength_log.csv, each session's best estimated 1RM against the best before
    the deficit season started (or, with no lift logged before it, the best of its first two sessions in it). Flags a lift
    whose last `LIFT_DROP_SESSIONS` sessions are each `LIFT_DROP_PCT` or more under that baseline."""
    seasons = [x for x in deficit_seasons(data["plan"]) if x[0] - timedelta(days=60) <= today <= x[1] + timedelta(days=28)]
    if not seasons:
        return {"in_season": False, "lifts": []}
    s0 = seasons[0][0]
    ramp = ramp_days(data.get("strength_rows") or [])
    by = {}
    for x in data.get("strength_log") or []:
        ex, dd = x.get("exercise_id"), x.get("date")
        v = e1rm(num(x.get("load_lb")), num(x.get("reps")))
        if not ex or not dd or v is None or d(dd) > today or any(a <= dd <= b and ex in ids for a, b, ids in ramp):
            continue
        by.setdefault(ex, {})
        by[ex][dd] = max(by[ex].get(dd, 0), v)
    lifts = []
    for ex, sess in sorted(by.items()):
        days = sorted(sess)
        pre = [sess[x] for x in days if d(x) < s0]
        base_from = "before the deficit" if pre else "first two sessions in the deficit"
        base = max(pre) if pre else (max(sess[x] for x in days[:2]) if len(days) >= 3 else None)
        if base is None:
            continue
        after = [x for x in days if d(x) >= s0] if pre else days[2:]
        last_days = after[-LIFT_DROP_SESSIONS:]
        drops = [r((sess[x] - base) / base * 100, 1) for x in last_days]
        lifts.append({"exercise_id": ex, "baseline_e1rm_lb": r(base, 1), "baseline_from": base_from, "last_sessions": last_days,
                      "last_change_pct": drops, "flag": len(drops) >= LIFT_DROP_SESSIONS and all(x <= -LIFT_DROP_PCT for x in drops)})
    return {"in_season": True, "season_start": iso(s0), "lifts": lifts,
            "ramp_skipped": [{"start": a, "end": b, "lifts": sorted(ids)} for a, b, ids in ramp],
            "rule": f"estimated 1RM (Epley) {LIFT_DROP_PCT:g}% or more under the pre-deficit best on {LIFT_DROP_SESSIONS} sessions in a row",
            "provenance": "Reported lift log; estimated 1RM Calculated (Epley); threshold Inferred"}


def lean_flags(bc, sg=None):
    """Lean mass guard (CURRENT-STATE Body composition; the athlete, Nov 21, 2026, rules audit, replacing the 1 and 2 lb BIA
    lean rule of Oct 24 and Nov 11): strength leads, Hume's own Lean Mass confirms monthly, and the daily calculated lean
    never flags (a deficit drains water and glycogen, which a BIA scale reads as lean)."""
    flags = []
    rule = "body composition (CURRENT-STATE)"
    down = [x for x in (sg or {}).get("lifts", []) if x["flag"]]
    hl = bc.get("hume_lean") or {}
    hpct = hl.get("month_change_pct")
    if down:
        names = ", ".join(f"{x['exercise_id'].replace('_', ' ')} ({x['last_change_pct'][-1]:+.0f}%)" for x in down)
        flags.append({"rule": rule, "text": f"Lean mass guard: estimated 1RM down {LIFT_DROP_PCT:g}% or more on two sessions in a row for {names}. Check protein (~150 g), both lifts this week and sleep; if it holds another week, a week at maintenance."})
    if hpct is not None and hpct <= -HUME_DROP_PCT:
        flags.append({"rule": rule, "text": f"Lean mass guard: Hume's own Lean Mass is {hpct:+.1f}% vs its pre-deficit baseline on the monthly screen ({hl.get('month_latest')}). " + ("Strength is down too: a week at maintenance." if down else "Strength is holding, so likely water: protect protein and both lifts, and check again at the next monthly screen.")})
    return flags

def build_flags(f, th):
    flags = []
    fr, fe, ya, ld, wk, bl, wt, rc = f["freshness"], f["feel"], f["yesterday"], f["load"], f["week"], f["block"], f["weight"], f["races"]
    flags += [{"rule": "data quality", "text": t} for t in fr["flags"]]
    if fe.get("today_missing"):
        flags.append({"rule": "5a feel", "text": "No feel answers today (" + ("none recorded yet" if not fe.get("ever_answered") else "30 or more days since the last" if fe["days_since_last_answer"] >= 30 else f"{fe['days_since_last_answer']} days since the last") + f"). Unknown, not assumed; link the dashboard only if a missing answer changes a decision."})
    if fe.get("energy_or_legs_at_or_below_2"):
        flags.append({"rule": "5a", "text": "Energy or legs at 2 or below: fallback."})
    if fe.get("two_mornings_low"):
        flags.append({"rule": "5a", "text": "Two mornings in a row a full point or more below the 14-day mean: back off."})
    np_ = f.get("night_pattern") or {}
    NP = {"yellow": "Night pattern ({why}): Yellow, cut 20 to 40 percent (RULES 5 night pattern, 6).",
          "easier_size": "Night pattern ({why}): offer the easier size as the smart pick; the call can stay Green.",
          "room_to_push": "Night pattern ({why}): room to push on a key session if the athlete feels up for it; the strong-day bound is on offer if nothing else objects."}
    if np_.get("suggest") in NP and not f.get("readiness_score"):  # the score replaces the night pattern (RULES 5)
        flags.append({"rule": "5 night pattern", "text": NP[np_["suggest"]].format(why=np_.get("why"))})
    eh = f.get("easy_hr") or {}
    if eh.get("offer_at_review"):
        moves = "; ".join(f"{k} {eh['in_use'][k]} to {eh['calculated'][k]}" for k in eh["differs"])
        flags.append({"rule": "5a easy HR", "text": f"Block review: the calculated easy heart rate differs ({moves} bpm). Offer the change as a card; the HR tiles restart their history if it moves."})
    if fe.get("stress_at_or_above_4"):
        flags.append({"rule": "5a", "text": "Stress 4 or above: trim the optional layer and protect sleep."})
    if fe.get("energy_and_legs_at_or_above_4"):
        flags.append({"rule": "5a / 13 push", "text": "Energy and legs both 4 or above: the strong-day bound is allowed if nothing else objects."})
    s = fe.get("pain_streak_mornings") or 0
    tm = fe.get("tendon_pain")
    where = ', '.join(fe.get('pain_streak_sites') or []) or 'a site'
    if tm and (s >= th["pain_persistent_mornings_physio"] or (s >= 7 and not tm["improving"])):
        flags.append({"rule": "5a tendon pain", "text": f"Tendon pain at {where} on {s} mornings in a row{'' if tm['improving'] else ', not improving over the week'}: recommend a physio or sports medicine look; keep loading within the pain model meanwhile."})
    elif tm and tm["within_model"]:
        flags.append({"rule": "5a tendon pain", "text": f"Tendon pain at {where} ({s} mornings): settled by this morning and the weekly trend is not rising, so train as planned. Pain up to hurts during is fine; stop always stops; check again tomorrow morning."})
    elif tm:
        why = "worse this morning than yesterday" if not tm["settled_next_morning"] else "the weekly trend is rising" if tm["week_rising"] else "pain at stop"
        flags.append({"rule": "5a tendon pain", "text": f"Tendon pain at {where}: {why}. Drop a step today (shorter, flatter or slower) and keep the calf and tendon loading."})
    elif s >= th["pain_persistent_mornings_physio"]:
        flags.append({"rule": "5a persistent twinge", "text": f"Pain above none at {', '.join(fe['pain_streak_sites']) or 'a site'} on {s} mornings in a row: recommend a physio or sports medicine look; hold load, no new stressor, load test before running."})
    elif s >= th["pain_persistent_mornings_flag"]:
        flags.append({"rule": "5a persistent twinge", "text": f"Pain above none at {', '.join(fe['pain_streak_sites']) or 'a site'} on {s} mornings in a row: hold load at or below current, no new stressor, load test before running."})
    # pain near a key session
    key_soon = [k for k in rc.get("upcoming", []) if k["within_3_days"]]
    near = f["week"].get("key_long_or_race_within_3_days", [])
    today_pain = (fe.get("today") or {}).get("pain") or 0
    if (near or key_soon) and today_pain > 0:
        flags.append({"rule": "5a pain near a key session", "text": "Pain above none within 3 days of a key, long or race session: load test first (walk, stairs, hops) and the fallback unless clearly better."})
    for m in ya["yesterday"]["plan"]:
        if m["completion"] == "over":
            flags.append({"rule": "13 restraint signal", "text": f"Yesterday's {m['planned']['type']} went beyond the strong-day bound ({m['minutes_vs_nominal_pct']:+.0f}% vs nominal). Name it once with numbers; adjust the next easy day."})
        if m["easy_but_hard"]:
            flags.append({"rule": "5a", "text": f"Yesterday's easy {m['planned']['type']} ran hard (HR above the guardrail or RPE 5+). Name it once; adjust the next easy day."})
    if ya["today"]["already_trained"]:
        flags.append({"rule": "5.5", "text": "A session already happened today: assess it and prescribe nothing extra."})
    for aid in ya["yesterday"]["long_session_fuel_ask"]:
        flags.append({"rule": "13 fueling", "text": f"Session {aid} was 90 min+ with no fuel note: ask once what was eaten and drunk."})
    if ld.get("longest_run_30d"):
        c = ld["longest_run_30d"]
        flags.append({"rule": "3 spike", "text": f"Next run cap: about {c['next_run_cap_minutes']} min / {c['next_run_cap_miles']} mi (longest in 30 days {c['minutes']} min on {c['date']}), unless a named exception."})
    if wk.get("planned_over_budget"):
        flags.append({"rule": "4 budget", "text": f"This week plans {wk['planned_hours']} h against a {wk['budget_hours'][0]} to {wk['budget_hours'][1]} h budget ({wk['budget_period']}). Say which optional session gives."})
    if bl.get("block") is not False and bl.get("stated_hours_exceed_budget"):
        flags.append({"rule": "4 budget", "text": f"The current block states {bl['stated_hours_per_week']} h/week against a {bl['budget_hours_in_block']} h budget ({bl['budget_period']}). A recorded decision is needed."})
    for b in bl.get("upcoming_blocks_over_budget", []):
        flags.append({"rule": "4 budget (upcoming)", "text": f"{b['label']} ({b['name']}) from {b['start']} states {b['stated'][0]} to {b['stated'][1]} h/week against a {b['budget'][0]} to {b['budget'][1]} h budget ({b['budget_period']}; {b['severity']}). Resolve before the block starts (goal conflict 6)."})
    for race in rc.get("upcoming", []):
        if race.get("margin_overall") and race["margin_overall"]["thin"]:
            flags.append({"rule": "10 cutoffs", "text": f"{race['name']}: worst-case margin to the overall limit is {race['margin_overall']['worst_case']} (thin)."})
        if race.get("limit_minutes") is None and (race.get("limit") or "").strip().lower() != "none" and race.get("priority") in ("A", "B") and race["days_to_go"] <= 240:
            flags.append({"rule": "10 cutoffs", "text": f"{race['name']} has no time limit on file; every A/B race forecast must state its cutoff margin."})
    flags += registration_flags(f)
    flags += bp_week_flags(f)
    flags += new_scale_flags(date.fromisoformat(f["meta"]["date"]))
    bc = wt.get("body_comp") or {}
    flags += heartbeat_flags(f)
    flags += build_problem_flags()
    flags += goal_flags(f)
    flags += steps_flags(f)
    flags += lean_flags(bc, f["weight"].get("strength_guard"))
    flags += sleep_week_flags(f)
    if wt.get("fuel_mode_today", {}).get("mode") in ("deficit", "recovery_deficit"):
        flags.append({"rule": "7 fuel", "text": f"Fuel mode today: {wt['fuel_mode_today']['mode']} ({wt['fuel_mode_today']['reason']}); tomorrow: {wt['fuel_mode_tomorrow']['mode']}."})
    mfood = f.get("morning_food") or {}
    for when in ("today", "tomorrow"):
        m = mfood.get(when) or {}
        if mfood.get("applies") and m.get("eat_early"):
            at = "noon" if m["first_meal"] == "12:00" else m["first_meal"]
            sess = ", ".join(m["sessions"])
            lead = f"eat before {at} for {sess}" if m["certain"] else f"eat before {at} if {sess} starts before then"
            flags.append({"rule": "7 fuel (morning food)", "text": f"Morning food {when}: {lead}. " + "; ".join(m["what"]).capitalize() + "."})
    pr = f["predictions"]
    if pr.get("unscored_predictions"):
        flags.append({"rule": "reconcile", "text": f"Unscored predictions: {', '.join(pr['unscored_predictions'])}. Run coach/tools/reconcile.py."})
    rs = f["response"]["easy_day_overrun"]
    if rs["n_easy_days_matched"] >= th["profile_fact_min_observations"] and (rs["rate"] or 0) >= 0.5:
        flags.append({"rule": "response profile", "text": f"Easy days overrun {rs['overrun']} of {rs['n_easy_days_matched']} in 28 days: narrow the band or move the stop condition inside the session (RESPONSE-PROFILE.md)."})
    if f["calibration"].get("guardrail_retire_candidate"):
        flags.append({"rule": "5a guardrail", "text": "All recent easy-rated sessions sat under the HR guardrail: propose retiring it."})
    return flags


def section_bp_week(today):
    """When the next home blood pressure week is due (bp_cadence.py; 6.4.0)."""
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import bp_cadence
        nw = bp_cadence.from_repo(ROOT, today)
        nw["say_today"] = bp_cadence.say_today(nw, today)
        nw["line"] = bp_cadence.flag_text(nw)
        return nw
    except Exception as e:  # never block the check-in
        return {"error": f"bp_cadence.py failed: {e}"}


def build_problem_flags():
    """What the dashboard build caught and kept going past (build row `problems`, 6.222.0; the athlete, Dec 7, 2026, after the
    Strength tile sat empty for five weeks behind a silent fallback): one data quality line, so it is said the day it breaks."""
    try:
        rows = __import__("coach_json").decode(read_json("coach/dashboard/coach.json", {}).get("rows", []))  # words put back (6.192.0)
    except (OSError, ValueError, ImportError):
        return []
    b = next((r for r in rows if isinstance(r, dict) and r.get("kind") == "build"), {})
    p = b.get("problems") if isinstance(b.get("problems"), str) else ""
    return [{"rule": "data quality", "text": f"Dashboard build problem: {p}. Say it in the check-in's last line; a thread fixes it."}] if p else []


def new_scale_flags(today):
    """A comparison that first showed on a Fitness tile today or yesterday (markers.py first_seen; alpha race_toggles, 6.124.0):
    one line, said once, so a new race field or a filed norms table never arrives unannounced."""
    try:
        rows = __import__("coach_json").decode(read_json("coach/dashboard/coach.json", {}).get("rows", []))  # words put back (6.192.0)
        y = (today - timedelta(days=1)).isoformat()
        out = []
        for m in rows:
            if m.get("kind") != "marker" or m.get("section") == "pair" or not m.get("scales"):
                continue
            for sc in json.loads(m["scales"]):
                if sc.get("first_seen") and sc["first_seen"] >= y and sc.get("id") != "general":
                    lvl = str(sc.get("rank") or "").split(" (")[0]
                    out.append(f"New on {m.get('label') or m['key']}: {sc.get('label')}" + (f" (you'd be {lvl})" if lvl else ""))
        return [{"rule": "new comparison (race_toggles)", "text": "; ".join(out[:3]) + ". Say it once, as news, not as a level up."}] if out else []
    except Exception as e:  # never block the check-in
        return [{"rule": "data quality", "text": f"New comparison check failed ({e})."}]


def bp_week_flags(f):
    # only for someone who keeps home blood pressure weeks: setup drops the home_bp path when it was not chosen
    if not any(p.get("id") == "home_bp" for p in read_json("coach/ops/data_paths.json", {}).get("paths", [])):
        return []
    nw = f.get("bp_week") or {}
    if nw.get("error"):
        return [{"rule": "data quality", "text": f"Home BP cadence failed ({nw['error']}). Say it in the check-in's last line."}]
    return [{"rule": "home BP week (HOME-BP.md)", "text": nw["line"]}] if nw.get("say_today") else []


def section_block_brief(today):
    """The block brief's focus KPIs with progress and Sunday lines, and what the coach owes (coach/engine/BLOCK-BRIEF.md)."""
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import brief
        return brief.facts(today)
    except Exception as e:  # never block the check-in
        return {"error": f"brief.py failed: {e}"}


def mark_partial(night, fresh):
    """Refuse a band for last night's wellness values that synced only partly (freshness today_partial)."""
    if not night.get("is_last_night"):
        return
    for k in fresh.get("today_partial") or []:
        m = (night.get("metrics") or {}).get(k)
        if m is not None:
            m.update({"partial": True, "z": None, "position": None,
                      "band_note": "partial night: the watch had not synced past waking when Garmin was pulled; not scored"})


def build(today):
    data = load_all()
    th = data["schemas"].get("thresholds", {})
    prof = data["profile"]
    f = {"meta": {"date": iso(today), "weekday": today.strftime("%A"), "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "timezone": prof.get("timezone"), "schemas_version": data["schemas"].get("version"),
                  "inputs": {"summary_rows": len(data["summary"]), "activities": len(data["acts"]), "feel_daily_rows": len(data["feel_daily"]), "feel_session_rows": len(data["feel_sessions"]), "outcomes_rows": len(data["outcomes"])}}}
    f["freshness"] = section_freshness(today, data)
    f["night"] = section_night(today, data, th)
    mark_partial(f["night"], f["freshness"])
    f["feel"] = section_feel(today, data, th)
    f["sleep_week"] = section_sleep_week(today, data, prof)
    f["night_pattern"] = section_night_pattern(today, data, th, f["night"], f["feel"])
    f["readiness_level"] = section_readiness_level(th, (data["schemas"].get("feel") or {}).get("pain") or {}, f["night_pattern"], f["feel"])
    import alpha  # noqa: E402  (feature stages, coach/ops/alpha.json)
    if alpha.on("readiness_score"):
        rs = section_readiness_score(today, data, th, f["night"], f["feel"])
        f["readiness_score"] = rs
        if rs["level"]:
            f["readiness_level"] = {"level": rs["level"], "size": rs["size"], "why": rs["why"], "based_on": rs["based_on"],
                                    "score": rs["score"], "from": "readiness_score", "provenance": rs["provenance"]}
    f["yesterday"] = section_yesterday(today, data, prof, th)
    f["load"] = section_load(today, data, th)
    f["week"] = section_week(today, data, prof)
    f["block"] = section_block(today, data, prof)
    f["block_brief"] = section_block_brief(today)
    f["weight"] = section_weight(today, data, prof, th)
    f["weight"]["body_comp"] = section_body_comp(today, data)
    f["weight"]["strength_guard"] = strength_guard(today, data)
    f["morning_food"] = section_morning_food(today, data, prof)
    f["week_ahead"] = section_week_ahead(today, data, prof)
    f["races"] = section_races(today, data)
    f["calibration"] = section_calibration(today, data, prof, th)
    f["easy_hr"] = section_easy_hr(today, prof, f["block"])
    f["predictions"] = section_predictions(today, data)
    f["response"] = section_response(today, data, th)
    import outcomes  # noqa: E402  (imports this module; loaded late)
    f["outcomes"] = outcomes.section(today, data)
    f["heartbeat"] = section_heartbeat(today)
    import goal_check  # noqa: E402  (one home for dated goals, Nov 12, 2026)
    f["goals"] = goal_check.section(ROOT)
    import steps  # noqa: E402  (morning run steps record, 6.28.0)
    f["steps"] = steps.section(today, ROOT)
    f["bp_week"] = section_bp_week(today)
    import lift_pace  # noqa: E402  (learned lift minutes a set; size strength rows by it, Dec 7, 2026)
    f["lift_pace"] = lift_pace.section(today, ROOT)
    import experiments  # noqa: E402  (personal experiments record, roadmap week 3)
    f["experiments"] = experiments.section(today, ROOT)
    f["flags"] = build_flags(f, th)
    import units  # noqa: E402  (the person's own units in every line the coach reads out; A coach for any person, Nov 16, 2026)
    u = units.setting(ROOT)
    f["units"] = u
    f["flags"] = [{**fl, "text": units.text(fl.get("text"), u)} for fl in f["flags"]]
    return f


def live_check_flags(root=None):
    """The live data checks (coach/tests/live) that fail today, as one data quality line (Dec 7, 2026). CI runs them after
    every push but only reports, and from Dec 1 to Dec 7 four PRs left the rule map checks red with nobody told; the
    morning run now says it the day a check goes red. Each check names what is wrong (live_checks.py, 6.243.1: from Dec 12
    to 15 the line said "every ready metric has a figure" while Bike speed sat blank). Run from main() only, never from
    build(), so unit tests stay off live files."""
    import live_checks
    fails = live_checks.run(root or ROOT)
    return [{"rule": "data quality", "text": live_checks.flag_text(fails)}] if fails else []


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="YYYY-MM-DD (default: today in the athlete's timezone)")
    ap.add_argument("--out", default="coach/facts.json")
    ap.add_argument("--print", action="store_true", help="print a short summary")
    args = ap.parse_args()
    prof = read_json("coach/athlete/profile.json", {})
    tz = ZoneInfo(prof.get("timezone", "America/New_York"))
    today = d(args.date) if args.date else datetime.now(tz).date()
    import hr_anchor  # noqa: E402  the profile's anchors for brief.facts, never the 130 default (Dec 10, 2026)
    hr_anchor.ensure(".", today)
    f = build(today)
    f["flags"] += live_check_flags()
    with open(args.out, "w") as fh:
        json.dump(f, fh, indent=1, ensure_ascii=False, default=str)
        fh.write("\n")
    if args.print:
        n = f["night"]
        print(f"{f['meta']['date']} night {n.get('night')} ({'last night' if n.get('is_last_night') else 'OLDER'})")
        for k, m in (n.get("metrics") or {}).items():
            print(f"  {k}: {m['value']} (mean {m['mean']} sd {m['sd']} n {m['n']} z {m['z']})")
        print("flags:")
        for fl in f["flags"]:
            print(f"  [{fl['rule']}] {fl['text']}")
    print(f"wrote {args.out}: {len(f['flags'])} flags")


if __name__ == "__main__":
    main()
