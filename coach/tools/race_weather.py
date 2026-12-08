"""Race week forecast into coach/races.json (6.228.0, RUNBOOK Data step 6; the athlete, Dec 8, 2026, "Yes, build it").

GitHub fetches the forecast with every Garmin pull (scripts/pull_race_weather.py, data/race_weather.json); this copies
it into each race 7 or fewer days out, so no unattended run has to fetch a web page (that fetch waited for a permission
tap and was refused most race weeks, Oct to Dec 2026). Sets wx_kind "forecast", wx_hi, wx_lo (the night into race
morning), wx_text, wx_src, wx_at and wx_days ('YYYY-MM-DD|hi|lo|text;...' from today to race day, as season.js reads
it). wx_plan stays the coach's: the printed lines say when race day changed so the coach rereads it.

CLI: python3 coach/tools/race_weather.py apply [YYYY-MM-DD]   writes coach/races.json, prints one line per race
     python3 coach/tools/race_weather.py show  [YYYY-MM-DD]   the same lines, writes nothing
"""
import json
import os
import sys
from datetime import date, datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RACES = "coach/races.json"
FILE = "data/race_weather.json"
RACE_WEEK = 7
STALE_HOURS = 36  # as data_paths.json race_weather max_age_hours


def _read(root, rel, default):
    try:
        with open(os.path.join(root, rel), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def _issued_words(f, tz="America/New_York"):
    """'NWS point forecast (issued 6:53 AM Dec 7)' or 'Open-Meteo (fetched 7:46 AM Dec 8)', in local time."""
    stamp, verb = (f.get("issued_utc"), "issued") if f.get("issued_utc") else (f.get("fetched_at_utc"), "fetched")
    name = "NWS point forecast" if f.get("source") == "NWS" else (f.get("source") or "forecast")
    try:
        from zoneinfo import ZoneInfo
        t = datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).astimezone(ZoneInfo(tz))
        return "%s (%s %s)" % (name, verb, t.strftime("%-I:%M %p %b %-d"))
    except Exception:  # no stamp or no zone data: the source alone
        return name


def fields(f, tz="America/New_York"):
    """The races.json weather fields for one forecast entry, or None when it has no race day."""
    days = {x["date"]: x for x in f.get("days") or []}
    rd = days.get(f.get("date"))
    if not rd:
        return None
    text = rd.get("text") or ""
    if rd.get("rain_pct"):
        text += "; rain chance %d%%" % rd["rain_pct"]
    text += "; low %d the night before" % rd["low_f"]
    if rd.get("wind_mph"):
        text += "; wind to %d mph" % rd["wind_mph"]
    stamp = f.get("fetched_at_utc") or ""
    return {"wx_kind": "forecast", "wx_hi": rd["high_f"], "wx_lo": rd["low_f"], "wx_text": text,
            "wx_src": _issued_words(f, tz), "wx_at": stamp[:10],
            "wx_days": ";".join("%s|%s|%s|%s" % (d, x["high_f"], x["low_f"], x.get("text") or "")
                                for d, x in sorted(days.items()) if d <= f["date"])}


def run(today=None, root=ROOT, write=True, now_utc=None):
    today = today or date.today()
    now_utc = now_utc or datetime.now(timezone.utc)
    races = _read(root, RACES, None)
    wx = _read(root, FILE, {})
    if not races:
        return ["race weather: no races file"]
    tz = (_read(root, "coach/athlete/profile.json", {}) or {}).get("timezone") or "America/New_York"
    lines, changed = [], False
    try:
        age = (now_utc - datetime.fromisoformat(wx["fetched_at_utc"].replace("Z", "+00:00"))).total_seconds() / 3600
    except (KeyError, TypeError, ValueError, AttributeError):
        age = None
    by_id = {f.get("race_id"): f for f in wx.get("races") or [] if isinstance(f, dict)}
    for r in races.get("rows", []):
        if r.get("kind") != "race" or r.get("status") not in ("registered", "planned"):
            continue
        try:
            out = (date.fromisoformat(str(r.get("date"))[:10]) - today).days
        except ValueError:
            continue
        if not 0 <= out <= RACE_WEEK:
            continue
        name = r.get("public_name") or r.get("name") or r.get("race_id")
        f = by_id.get(r.get("race_id"))
        new = fields(f, tz) if f and f.get("date") == str(r.get("date"))[:10] else None
        if not new:
            lines.append("race weather: %s in %d days has no forecast in %s; last values kept (wx_at %s)"
                         % (name, out, FILE, r.get("wx_at") or "none"))
            continue
        moved = (r.get("wx_hi"), r.get("wx_lo"), str(r.get("wx_text") or "").split(";")[0]) != \
                (new["wx_hi"], new["wx_lo"], new["wx_text"].split(";")[0])
        if any(r.get(k) != v for k, v in new.items()):
            r.update(new)
            changed = True
        lines.append("race weather: %s in %d days: %s°/%s° %s, %s%s" % (
            name, out, new["wx_hi"], new["wx_lo"], new["wx_text"].split(";")[0], new["wx_src"],
            "; race day CHANGED, recheck wx_plan" if moved else "; race day unchanged"))
    if age is not None and age > STALE_HOURS:
        lines.append("race weather: %s is %d h old (GitHub step not landing)" % (FILE, age))
    if changed and write:
        with open(os.path.join(root, RACES), "w", encoding="utf-8") as fh:
            json.dump(races, fh, indent=1, ensure_ascii=False)
            fh.write("\n")
    return lines


def main(argv):
    if not argv or argv[0] not in ("apply", "show"):
        print(__doc__)
        return 2
    today = date.fromisoformat(argv[1]) if len(argv) > 1 else None
    for line in run(today, write=argv[0] == "apply") or ["race weather: no race in the next 7 days"]:
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
