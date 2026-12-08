"""Race forecast for every race 16 or fewer days out, fetched by GitHub (6.228.0; the athlete, Dec 8, 2026: "Are you having
issues automatically accessing my weather?", then "Yes, build it").

Why here and not in the morning run: the 7:45 run fetched the NWS page itself (RUNBOOK Data step 6) and in an
unattended run that fetch waits for a permission tap nobody gives, so it was refused most race weeks (Oct to
Dec 2026). GitHub Actions has no such prompt, the way data/weather.json has always
landed. The morning run now only copies this file into coach/races.json (coach/tools/race_weather.py apply).

What goes out: each race's start area coordinates (public, from coach/races.json lat/lon) and nothing else; never a
name or any health data. Source: the National Weather Service API for US start areas (the forecast the coach used
before), Open-Meteo for races abroad, beyond the NWS 7 days, or when NWS fails. Writes data/race_weather.json:
{fetched_at_utc, races: [{race_id, date, source, issued_utc, fetched_at_utc, days: [{date, high_f, low_f, text, rain_pct, wind_mph}]}]}.
The file is rewritten on every pull, with an empty list when no race is near, so its stamp says the step ran
(data_paths.json `race_weather`, alert on). It never fails the pull: if every fetch for a near race fails, the last
file stays and the heartbeat names it late the next morning.
"""
import datetime
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "race_weather.json")
RACES = os.path.join(ROOT, "coach", "races.json")
AHEAD_DAYS = 16  # Open-Meteo's longest forecast; the morning run copies from 7 days out (RUNBOOK step 6)
STATUSES = ("registered", "planned")
UA = {"User-Agent": "coach-race-weather", "Accept": "application/geo+json"}
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pull_weather  # noqa: E402  (the WMO words and the profile timezone)


def today_local(root=ROOT):
    try:
        from zoneinfo import ZoneInfo
        tz = pull_weather.json_tz(root)
        if tz and tz != "auto":
            return datetime.datetime.now(ZoneInfo(tz)).date()
    except Exception:  # no profile or an unknown zone: the date in UTC is near enough for a 16 day window
        pass
    return datetime.datetime.now(datetime.timezone.utc).date()


def near_races(rows, today, ahead=AHEAD_DAYS):
    """Registered or planned races from today through `ahead` days out that carry a start area."""
    out = []
    for r in rows or []:
        if not isinstance(r, dict) or r.get("kind") != "race" or r.get("status") not in STATUSES:
            continue
        try:
            day = datetime.date.fromisoformat(str(r.get("date"))[:10])
            lat, lon = round(float(r["lat"]), 4), round(float(r["lon"]), 4)
        except (KeyError, TypeError, ValueError):
            continue
        if 0 <= (day - today).days <= ahead:
            out.append({"race_id": r.get("race_id"), "date": day.isoformat(), "lat": lat, "lon": lon})
    return out


def in_us(lat, lon):
    """NWS covers the US and its territories; a rough box is enough to pick the first source to try."""
    return 17.5 <= lat <= 72 and -180 <= lon <= -64


def _get(url, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return json.load(r)


def _mph(text):
    nums = [int(n) for n in re.findall(r"\d+", str(text or ""))]
    return max(nums) if nums else None


def shape_nws(periods, start, end):
    """Day rows from NWS 12 hour periods: high from the daytime period, low from the night that ends that morning
    (the race morning's cold), else that day's own night."""
    days, night_into = {}, {}
    for p in periods or []:
        try:
            t = datetime.datetime.fromisoformat(p["startTime"])
        except (KeyError, TypeError, ValueError):
            continue
        rain = (p.get("probabilityOfPrecipitation") or {}).get("value")
        if p.get("isDaytime"):
            days[t.date()] = {"date": t.date().isoformat(), "high_f": p.get("temperature"), "low_f": None,
                              "text": p.get("shortForecast") or "", "rain_pct": rain, "wind_mph": _mph(p.get("windSpeed"))}
        else:
            # a night starting in the evening runs into the next morning
            morning = t.date() + datetime.timedelta(days=1) if t.hour >= 12 else t.date()
            night_into[morning] = p.get("temperature")
    out = []
    for day in sorted(days):
        row = days[day]
        row["low_f"] = night_into.get(day, night_into.get(day + datetime.timedelta(days=1)))
        if start <= day <= end and row["high_f"] is not None and row["low_f"] is not None:
            out.append(row)
    return out


def fetch_nws(lat, lon, start, end):
    point = _get("https://api.weather.gov/points/%s,%s" % (lat, lon))
    fc = _get(point["properties"]["forecast"])
    props = fc.get("properties") or {}
    return {"source": "NWS", "issued_utc": props.get("updateTime") or props.get("generatedAt"),
            "days": shape_nws(props.get("periods"), start, end)}


def fetch_open_meteo(lat, lon, start, end):
    q = {"latitude": round(lat, 2), "longitude": round(lon, 2), "daily": ",".join(pull_weather.DAILY),
         "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "timezone": "auto", "forecast_days": AHEAD_DAYS}
    body = _get(pull_weather.URL + "?" + urllib.parse.urlencode(q))
    shaped = pull_weather.shape({"town": "", "lat": lat, "lon": lon, "tz": "auto"}, body)
    days = [{k: x[k] for k in ("date", "high_f", "low_f", "text", "rain_pct", "wind_mph")}
            for x in shaped["days"] if start.isoformat() <= x["date"] <= end.isoformat()]
    return {"source": "Open-Meteo", "issued_utc": None, "days": days}


def forecast(race, today, nws=fetch_nws, om=fetch_open_meteo):
    """NWS first for a US race within its 7 days; Open-Meteo otherwise or when NWS fails or lacks race day."""
    day = datetime.date.fromisoformat(race["date"])
    tries = ([nws] if in_us(race["lat"], race["lon"]) and (day - today).days <= 6 else []) + [om]
    for fn in tries:
        try:
            got = fn(race["lat"], race["lon"], today, day)
        except Exception as e:  # a down service: try the next source
            print("race weather: %s %s not fetched (%s)" % (race["race_id"], fn.__name__, type(e).__name__))
            continue
        if any(x["date"] == race["date"] for x in got["days"]):
            return dict(race_id=race["race_id"], date=race["date"], **got)
    return None


def previous(path=OUT):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh).get("races") or []
    except (OSError, ValueError, AttributeError):
        return []


def merge(old, fresh, races):
    """One entry per near race: this pull's forecast, else the last one kept with its own fetched_at_utc, so a
    service down for one race never wipes the forecast the morning run already had."""
    keep = {x.get("race_id"): x for x in old if isinstance(x, dict)}
    out = []
    for r in races:
        x = fresh.get(r["race_id"]) or keep.get(r["race_id"])
        if x and x.get("date") == r["date"]:
            out.append(x)
    return out


def main():
    try:
        with open(RACES, encoding="utf-8") as fh:
            rows = json.load(fh).get("rows", [])
    except (OSError, ValueError):
        print("race weather: no races file, skipped")
        return 0
    today = today_local()
    races = near_races(rows, today)
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    fresh = {f["race_id"]: dict(f, fetched_at_utc=now) for f in (forecast(r, today) for r in races) if f}
    if races and not fresh:
        print("race weather: no forecast for %d near race(s), the last file stays" % len(races))
        return 0
    got = merge(previous(), fresh, races)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"fetched_at_utc": now, "races": got}, fh, indent=1)
        fh.write("\n")
    print("race weather: %d of %d near race(s)" % (len(got), len(races)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
