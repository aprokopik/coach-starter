"""Habits to build: the cap on how many the athlete works on at once (the athlete, Nov 16, 2026: "You can go up to three
habits, that be the max"). HABITS_MAX is the one home for the number; profile.json habits stays the one home for
the athlete's picks (BLOCK-BRIEF.md 2.5). build_dashboard.py keeps only the first HABITS_MAX, and
test_habits_card.py fails if profile.json or BLOCK-BRIEF.md disagree with it.

    python3 coach/tools/habits.py        print the athlete's habits and the cap
"""
import json
import os
import sys

HABITS_MAX = 3


def capped(rows):
    """The athlete's habit rows, at most HABITS_MAX, in the order they were agreed."""
    rows = [r for r in (rows or []) if r]
    if len(rows) > HABITS_MAX:
        print(f"habits: {len(rows)} agreed, keeping the first {HABITS_MAX} ({', '.join(rows[:HABITS_MAX])})", file=sys.stderr)
    return rows[:HABITS_MAX]


def load(root="."):
    with open(os.path.join(root, "coach", "athlete", "profile.json"), encoding="utf-8") as fh:
        return json.load(fh).get("habits") or {}





# ---------- life cycle (6.220.0 prototype, alpha habits_v2) ----------
# the athlete, Dec 7, 2026: "I want 3 days, 3 weeks, 3 months. That's the core 3 levels for habit building. After that, you can go
# to the next tier of the habit, or increase it ... only certain cases ... Such as lifting. There's a habit of sleep
# regularity. You can't really level up once you've hit your goal ... Cardio could increase. But importantly is making sure
# people get appropriate respect and kudos at various stages". Levels and words live in coach/engine/habits.json.
# A day counts when the habit happened that day (a lift, a cardio session, an easy day kept easy, a regular night).
# Level 1 (3 days): 3 counted days (in a row for a daily habit). Level 2 (3 weeks) and 3 (3 months, 13 weeks): a run of met
# weeks; one missed week keeps the run, a second in a row starts it again (LIBRARY PR-13; 2025 gym study gap week).
import glob  # noqa: E402
import statistics  # noqa: E402
from datetime import date, timedelta  # noqa: E402

CATALOG_PATH = os.path.join("coach", "engine", "habits.json")


def catalog(root="."):
    with open(os.path.join(root, CATALOG_PATH), encoding="utf-8") as fh:
        return json.load(fh)


def monday(d):
    return d - timedelta(days=d.weekday())


def sleep_mids(root="."):
    """{date: sleep midpoint in minutes after noon}, from the watch's nightly sleep (as markers.py sleepreg)."""
    out = {}
    for f in sorted(glob.glob(os.path.join(root, "data", "daily", "*.json"))):
        try:
            s = ((json.load(open(f, encoding="utf-8")).get("responses") or {}).get("sleep") or {}).get("dailySleepDTO") or {}
        except (OSError, ValueError):
            continue
        a, b = s.get("sleepStartTimestampLocal"), s.get("sleepEndTimestampLocal")
        if a and b and b > a:
            out[os.path.basename(f)[:10]] = ((a + b) / 2 / 60000 + 12 * 60) % 1440
    return out


def day_done(hid, d, data, mf, oc, ctx):
    """True when the habit happened on day d; None when there is nothing to count that day."""
    iso = mf.iso(d)
    if hid == "lift":
        return oc.lifted_on(iso, data)
    if hid == "cardio":
        return any(a["discipline"] != "strength" for a in mf.activity_rows(data, d))
    if hid == "mobility":
        return any(any(k in (a.get("type") or "").lower() for k in ("yoga", "mobility", "stretch", "pilates")) for a in mf.activity_rows(data, d))
    if hid == "easy":
        e = oc.easy_kept(d, d, data, data.get("profile", {}))
        return None if not e["done"] else e["kept"] == e["done"]
    if hid == "sleep_reg":
        mids = ctx.setdefault("mids", sleep_mids())
        m = mids.get(iso)
        if m is None:
            return None
        prior = [v for k, v in mids.items() if mf.iso(d - timedelta(days=28)) <= k < iso]
        if len(prior) < 7:
            return None
        return abs(m - statistics.median(prior)) <= ctx["cat"]["catalog"]["sleep_reg"]["window_min"]
    if hid == "plan":
        o = [x for x in data["outcomes"] if x.get("date") == iso]
        return None if not o else o[-1].get("actual_completion") in ("rest", "fallback", "nominal", "upper")
    return None


def week_count(hid, wk, data, mf, oc, today, ctx):
    """(count, hours) for the Monday to Sunday week from wk, through today."""
    end = min(wk + timedelta(days=6), today)
    days = [wk + timedelta(days=i) for i in range((end - wk).days + 1)]
    marks = [day_done(hid, d, data, mf, oc, ctx) for d in days]
    hours = None
    if hid == "cardio":
        hours = round(sum(float(a.get("minutes") or 0) for d in days for a in mf.activity_rows(data, d) if a["discipline"] != "strength") / 60, 1)
    return marks, hours


def met(hid, marks, hours, target, c):
    if hid == "cardio":
        return hours >= target
    if c["unit"] == "all":
        seen = [m for m in marks if m is not None]
        return None if not seen else all(seen)
    return sum(1 for m in marks if m) >= target


def levels(start, weeks, day_marks, cat):
    """weeks: [(monday, met True/False/None, finished)]; day_marks: [(date, done)] since start. Returns the level dates."""
    lv, got = cat["levels"], {}
    # level 1: 3 counted days (in a row for a daily habit)
    n = 0
    for d, m in day_marks:
        n = n + 1 if m else (n if m is None or not cat.get("_daily") else 0)
        if n >= lv[0]["days"]:
            got[lv[0]["id"]] = d
            break
    run = best = missed = 0
    note = ""
    for wk, ok, fin in weeks:
        if not fin or ok is None:
            continue
        if ok:
            run, missed, note = run + 1, 0, "met"
        elif missed + 1 > cat.get("gap_weeks", 1):
            run, missed, note = 0, missed + 1, "restart"
        else:
            missed, note = missed + 1, "missed once"
        best = max(best, run)
        for L in lv[1:]:
            if run >= L["weeks"] and L["id"] not in got:
                got[L["id"]] = (date.fromisoformat(wk) + timedelta(days=6)).isoformat()
    return got, run, best, note


def pain_days(data, today, days=28):
    rows = data.get("feel_daily") or []
    return sum(1 for r in rows if r.get("date") and str(today - timedelta(days=days)) < r["date"] <= str(today)
               and (float(r.get("pain") or 0) >= 3))


def recommend(hid, target, c, data, today, prof, active, cat):
    """The coach's pick at 3 months: levelup, graduate (keep it at this level, free the slot) or hold, with its reasons,
    and the habit to start next. Rules: coach/engine/habits.json recommend (each with its evidence)."""
    R, why = cat["recommend"], []
    pd = pain_days(data, today)
    if pd >= R["pain_days_hold"]:
        return {"pick": "hold", "why": [f"Pain 3 or more on {pd} days in the last 4 weeks: hold the level, no step up while it settles."], "next": None}
    if not c.get("ladder") or c.get("ceiling"):
        why.append(c.get("ceiling_why", "Nothing higher to reach: steady is the goal."))
        pick = "graduate"
    else:
        nxt = next((v for v in c["ladder"] if v > target), None)
        need = (prof.get("habit_goals") or {}).get(hid) or c.get("goal_dose")
        if need is None and c.get("dose_from") == "budget_hours":
            bh = prof.get("budget_hours") or {}
            per = next((p for p in bh.get("periods") or [] if p.get("start", "") <= today.isoformat() <= p.get("end", "")), None)
            need = per["lo"] if per else (bh.get("default") or [None])[0]
        if nxt is None:
            pick, why = "graduate", ["Top of the ladder."]
        elif need is not None and target >= need:
            pick, why = "graduate", [c.get("dose_why", "Your goals are met at this level.")]
        else:
            pick, why = "levelup", [c.get("levelup_why", "Your goals need more.")]
    # the next habit: the first of the coach's ranked list that is not on and not owned
    owned = {g.get("id") for g in (prof.get("habits") or {}).get("graduated") or []}
    nxt_h = next((x for x in R["next_rank"] if x["id"] not in active and x["id"] not in owned and x["id"] != hid), None)
    return {"pick": pick, "why": why, "next": nxt_h}


def state(today, data, mf, oc, root="."):
    """One row per active habit (kind habit_state), per graduated one (habit_owned), and the badge library (habit_badge)."""
    cat, h = catalog(root), load(root)
    prof = data.get("profile", {})
    out, ctx = [], {"cat": cat}
    active = capped(h.get("rows"))
    for i, hid in enumerate(active):
        c = cat["catalog"].get(hid)
        if not c:
            continue
        cc = {**cat, "_daily": c["per"] == "day"}
        target = (h.get("targets") or {}).get(hid, c["default"])
        start = date.fromisoformat((h.get("started") or {}).get(hid) or h.get("confirmed") or today.isoformat())
        wk, weeks, marks = monday(start + timedelta(days=6 if start.weekday() else 0)), [], []
        marks += [(mf.iso(start + timedelta(days=k)), day_done(hid, start + timedelta(days=k), data, mf, oc, ctx)) for k in range((wk - start).days)]
        while wk <= today:
            m, hrs = week_count(hid, wk, data, mf, oc, today, ctx)
            ok = met(hid, m, hrs, target, c)
            weeks.append((wk.isoformat(), ok, wk + timedelta(days=6) < today, sum(1 for x in m if x) if hid != "cardio" else hrs))
            marks += [(mf.iso(wk + timedelta(days=k)), x) for k, x in enumerate(m) if wk + timedelta(days=k) >= start]
            wk += timedelta(days=7)
        got, run, best, note = levels(start, [(w, ok, f) for w, ok, f, _ in weeks], marks, cc)
        cur = weeks[-1] if weeks and not weeks[-1][2] else None
        top = [L for L in cat["levels"] if not L.get("bonus")][-1]["id"]  # the coach's pick comes at 3 months; 1 year (Diamond) is a bonus level
        rec = recommend(hid, target, c, data, today, prof, active, cat) if top in got else None
        out.append({"kind": "habit_state", "id": hid, "order": i, "name": c["name"], "title": c["title"].replace("{n}", f"{target:g}"),
                    "unit": c["unit"], "per": c["per"], "target": target, "next": next((v for v in c.get("ladder") or [] if v > target), None),
                    "started": start.isoformat(), "stage": 1 + sum(1 for v in c.get("ladder") or [] if c["default"] < v <= target), "run": run, "best": best, "last": note,
                    "levels": ";".join(f"{L['id']}|{got.get(L['id'], '')}" for L in cat["levels"]),
                    "this_week": "" if not cur or (c["unit"] == "all" and cur[1] is None) else (0 if c["unit"] == "all" and not cur[1] else cur[3]), "this_met": "" if not cur or cur[1] is None else int(bool(cur[1])),
                    "today_done": "" if not marks or marks[-1][0] != mf.iso(today) or marks[-1][1] is None else int(bool(marks[-1][1])),
                    "weeks": ";".join(f"{w}|{'' if ok is None else int(ok)}" for w, ok, f, _ in weeks[-13:] if f),
                    "cue": (h.get("cues") or {}).get(hid, ""), "instant": c.get("instant") or "",
                    "rec": rec["pick"] if rec else "", "rec_why": " ".join(rec["why"]) if rec else "",
                    "rec_next": rec["next"]["id"] if rec and rec["next"] else "", "rec_next_why": rec["next"]["why"] if rec and rec["next"] else ""})
        for L in cat["levels"]:
            if L["id"] in got:
                out.append({"kind": "habit_badge", "habit": hid, "level": L["id"], "on": got[L["id"]], "target": target})
    for g in h.get("graduated") or []:
        c = cat["catalog"].get(g.get("id"), {})
        out.append({"kind": "habit_owned", "id": g.get("id"), "name": c.get("name", g.get("id")), "target": g.get("target"),
                    "unit": c.get("unit", ""), "since": g.get("on", "")})
        for L in cat["levels"]:
            out.append({"kind": "habit_badge", "habit": g.get("id"), "level": L["id"], "on": g.get("on", ""), "target": g.get("target")})
    # the coach's pick for an open slot (the athlete, Dec 7, 2026: "for add habit id like to see a coach reccomendation"): the first of
    # the coach's ranked list (habits.json recommend.next_rank, each with its reason) that is not on and not yours
    gone = set(active) | {g.get("id") for g in h.get("graduated") or []}
    pick = next(({"id": x["id"], "why": x["why"]} for x in cat["recommend"]["next_rank"] if x["id"] not in gone and x["id"] in cat["catalog"]), None)
    out.append({"kind": "habit_meta", "pick": json.dumps(pick) if pick and len(active) < HABITS_MAX else "", "levels": json.dumps(cat["levels"]), "catalog": json.dumps({k: {"name": v["name"], "title": v["title"], "default": v["default"], "who": v.get("who", "")} for k, v in cat["catalog"].items()}),
                "kudos": json.dumps(cat["kudos"])})
    return out


def apply_choice(hid, choice, on, root="."):
    """Record the athlete's tap: levelup (next ladder step, run starts again), graduate (frees the slot) or keep."""
    p = os.path.join(root, "coach", "athlete", "profile.json")
    with open(p, encoding="utf-8") as fh:
        prof = json.load(fh)
    h, c = prof.setdefault("habits", {}), catalog(root)["catalog"][hid]
    tg = h.setdefault("targets", {}).get(hid, c["default"])
    if choice == "hold":
        h.setdefault("held", {})[hid] = on
    elif choice == "levelup":
        nxt = next((v for v in c["ladder"] if v > tg), None)
        if nxt is None:
            raise SystemExit(f"{hid}: no step above {tg}")
        h["targets"][hid] = nxt
        h.setdefault("started", {})[hid] = on
    elif choice == "graduate":
        h["rows"] = [r for r in h.get("rows", []) if r != hid]
        h.setdefault("graduated", []).append({"id": hid, "target": tg, "on": on})
    with open(p, "w", encoding="utf-8") as fh:
        json.dump(prof, fh, indent=1)
        fh.write("\n")


def set_field(hid, field, value, root="."):
    """habit_cue (field cues) or habit_pick (adds the habit, starting next Monday, while a slot is open)."""
    p = os.path.join(root, "coach", "athlete", "profile.json")
    with open(p, encoding="utf-8") as fh:
        prof = json.load(fh)
    h = prof.setdefault("habits", {})
    if field == "cues":
        h.setdefault("cues", {})[hid] = value
    elif field == "pick":
        if hid in h.get("rows", []) or len(h.get("rows", [])) >= HABITS_MAX:
            raise SystemExit(f"{hid}: already on, or all {HABITS_MAX} slots taken")
        h.setdefault("rows", []).append(hid)
        h.setdefault("started", {})[hid] = value
    with open(p, "w", encoding="utf-8") as fh:
        json.dump(prof, fh, indent=1)
        fh.write("\n")


if __name__ == "__main__":
    # habits.py                          the athlete's habits and the cap
    # habits.py choice <id> levelup|graduate|keep <YYYY-MM-DD>   a habit_choice tap (the date the new goal starts)
    # habits.py cue <id> "<text>"        a habit_cue tap;   habits.py pick <id> <next Monday>   a habit_pick tap
    a = sys.argv[1:]
    if a and a[0] == "choice":
        apply_choice(a[1], a[2], a[3])
    elif a and a[0] == "cue":
        set_field(a[1], "cues", a[2])
    elif a and a[0] == "pick":
        set_field(a[1], "pick", a[2])
    else:
        h = load()
        print(f"habits: {', '.join(h.get('rows') or []) or 'none agreed'} (max {HABITS_MAX})")
