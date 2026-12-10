#!/usr/bin/env python3
"""Time for more lifts, picked per lift day (6.187.0; the athlete, Dec 2, 2026: "The 3 options for additional exercises has no
variation between them ... There should be custom to the day, every day that there's a lift session with different
variations. They don't always have to be back, core, and press").

Root cause: `lifts_extra` was hand-copied onto every lift row, so every day offered Back, Core and Push with the same
nine lifts. This tool writes it from one rule file, coach/engine/lift_extras.json:
- kinds weighted by the person's focus (profile.json `lift_extra_focus`, else the rule file's defaults)
- a kind used on the previous lift day, or earlier the same week, scores lower, so kinds rotate
- inside a kind, the lifts offered least this week and last lift day come first, so two lift days never match
- never a lift already in the day's session; only lifts the day's kit holds (hotel or home)
- legs (RULES 4): no leg kind on an upper day; the day before a hard key only leg lifts logged in the last 28 days
- a day with no lift planned (6.193.3; the athlete, Dec 4, 2026, Lifts tab on a ride day: "Why nothing here?"): its first row gets
  `lifts_extra_off`, picked the same way for the full routine, so lifting on any day still offers new lifts. These picks
  never count for the rotation (the planned lift days keep theirs).

  python3 coach/tools/lift_extras.py            print the picks for every lift row from this week on
  python3 coach/tools/lift_extras.py --write    write them into coach/week.json (rows from today on; earlier rows of
                                                the week still count for the rotation)
  python3 coach/tools/lift_extras.py --from YYYY-MM-DD
"""
import csv
import datetime as dt
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
RULE = "coach/engine/lift_extras.json"


def _load(rel, root=ROOT):
    with open(os.path.join(root, rel)) as fh:
        return json.load(fh)


def _date(s):
    return dt.date.fromisoformat(str(s)[:10])


def monday(d):
    return d - dt.timedelta(days=d.weekday())


def slot_ids(root=ROOT):
    rows = _load("coach/strength.json", root)["rows"]
    out = {}
    for r in rows:
        if r.get("kind") != "lift_ex" or not r.get("ex"):
            continue
        out[r["ex"]] = next((r[k] for k in ("id", "lib", "exercise", "exercise_id") if r.get(k)), None)
    return out


def day_lifts(row, slots):
    """Library ids the day's session already holds (a row with no `lifts` runs the full routine)."""
    codes = [c.strip() for c in str(row.get("lifts") or "").replace(",", ";").split(";") if c.strip()]
    if not codes:
        codes = list(slots)
    return {slots.get(c) or c for c in codes}


def logged_since(since, root=ROOT):
    path = os.path.join(root, "coach", "strength_log.csv")
    out = set()
    if not os.path.exists(path):
        return out
    with open(path) as fh:
        for r in csv.DictReader(fh):
            try:
                if _date(r["date"]) >= since and r.get("exercise_id"):
                    out.add(r["exercise_id"])
            except (KeyError, ValueError):
                continue
    return out


def days_to_next_hard(rows, d, hard):
    """Whole days from a lift on day d to the next hard key session after it (a hard key the same day comes first)."""
    nxt = [_date(r["date"]) for r in rows if r.get("kind") == "day" and r.get("key") and str(r.get("intensity")) in hard
           and _date(r["date"]) > d]
    return (min(nxt) - d).days if nxt else 99


def weights(rule, root=ROOT):
    w = dict(rule["weights_default"])
    try:
        prof = _load("coach/athlete/profile.json", root)
    except (OSError, ValueError):
        prof = {}
    w.update({k: float(v) for k, v in (prof.get(rule["weights_profile_key"]) or {}).items() if k in w and k != "about"})
    return w


def pick(rows, start=None, root=ROOT):
    """{(date, order): "Name: a;b;c | ..."} for every strength row from `start` on, in date order, and for the first row of
    every day with no strength row (written as `lifts_extra_off`; see off_days())."""
    rule = _load(RULE, root)
    lib = {e["id"]: e for e in _load("coach/exercises.json", root)["rows"]}
    slots = slot_ids(root)
    w = weights(rule, root)
    hard = set(rule["hard_intensity"])
    lifts = sorted((r for r in rows if r.get("kind") == "day" and r.get("type") == "strength"
                    and (start is None or _date(r["date"]) >= start)), key=lambda r: (r["date"], r.get("order", 0)))

    def choose(r, off, prev_kinds, prev_lifts, wk_kinds, wk_lifts):
        d = _date(r["date"])
        # a day with no lift: the kit from any of the day's titles ("hotel" anywhere that day), the full routine, not upper
        title = " ".join(str(x.get("title") or "") for x in rows if x.get("kind") == "day" and x.get("date") == r["date"]).lower() \
            if off else str(r.get("title") or "").lower()
        kit = next((v for k, v in rule["kit_from_title"].items() if k in title), rule["kit_default"])
        have = set(rule["kits"][kit])
        own = day_lifts({} if off else r, slots)
        upper = not off and ("upper" in title or "legs light" in title)
        gap = days_to_next_hard(rows, d, hard)
        familiar = logged_since(d - dt.timedelta(days=rule["familiar_days"]), root)

        def fits(i):
            e = lib.get(i)
            if not e or i in own or not set(e.get("needs") or []) <= have:
                return False
            if e.get("legs"):
                if upper:
                    return False
                if gap < 2 and i not in familiar:
                    return False
            return True

        scored = []
        for k in rule["kinds"]:
            if k["legs"] and upper:
                continue
            cands = [i for i in k["lifts"] if fits(i)]
            if len(cands) < rule["min_lifts_per_kind"]:
                continue
            s = w.get(k["id"], 1) - (rule["repeat_penalty_last_day"] if k["id"] in prev_kinds else 0) \
                - rule["repeat_penalty_week"] * wk_kinds.get(k["id"], 0)
            # least offered first; ties keep the rule file's order
            cands = sorted(cands, key=lambda i: (wk_lifts.get(i, 0) + (1 if i in prev_lifts else 0), k["lifts"].index(i)))
            scored.append((s, k, cands[:rule["lifts_per_kind"]]))
        scored.sort(key=lambda x: -x[0])
        chosen, used = [], set()
        for s, k, c in scored:
            c = [i for i in c if i not in used]
            if len(c) < rule["min_lifts_per_kind"]:
                continue
            chosen.append((k, c)); used.update(c)
            if len(chosen) == rule["kinds_per_day"]:
                break
        # legs keep getting skipped (RUNBOOK): when a leg kind fits the day, one of the choices is a leg kind
        if chosen and not any(k["legs"] for k, _ in chosen):
            lk = next(((k, [i for i in c if i not in used]) for s, k, c in scored if k["legs"]), None)
            if lk and len(lk[1]) >= rule["min_lifts_per_kind"]:
                used.difference_update(chosen[-1][1]); chosen[-1] = lk; used.update(lk[1])
        return chosen, used

    out, picked, prev_kinds, prev_lifts, week, wk_kinds, wk_lifts = {}, [], set(), set(), None, {}, {}
    weeks = {}  # monday -> (kind counts, lift counts) of its lift days
    for r in lifts:
        d = _date(r["date"])
        if monday(d) != week:
            week, wk_kinds, wk_lifts = monday(d), {}, {}
            weeks[week] = (wk_kinds, wk_lifts)
        chosen, used = choose(r, False, prev_kinds, prev_lifts, wk_kinds, wk_lifts)
        out[(r["date"], r.get("order", 0))] = " | ".join(f"{k['name']}: {';'.join(c)}" for k, c in chosen)
        picked.append((d, {k["id"] for k, _ in chosen}, set(used)))
        prev_kinds = {k["id"] for k, _ in chosen}
        prev_lifts = set(used)
        for k, c in chosen:
            wk_kinds[k["id"]] = wk_kinds.get(k["id"], 0) + 1
            for i in c:
                wk_lifts[i] = wk_lifts.get(i, 0) + 1
    # days with no lift, after the lift days: steer clear of the lift days either side and of the week's picks, and never
    # move the rotation (the planned lift days keep theirs)
    for r in off_days(rows, start):
        d = _date(r["date"])
        before = [p for p in picked if p[0] < d][-1:]
        after = [p for p in picked if p[0] > d][:1]
        pk = set().union(*[p[1] for p in before + after]) if before + after else set()
        pl = set().union(*[p[2] for p in before + after]) if before + after else set()
        wk_k, wk_l = weeks.get(monday(d), ({}, {}))
        chosen, _ = choose(r, True, pk, pl, wk_k, wk_l)
        out[(r["date"], r.get("order", 0))] = " | ".join(f"{k['name']}: {';'.join(c)}" for k, c in chosen)
    return dict(sorted(out.items()))


def _log_rows(root=ROOT):
    """(date, exercise id) for every logged set in coach/strength_log.csv."""
    path = os.path.join(root, "coach", "strength_log.csv")
    out = []
    if not os.path.exists(path):
        return out
    with open(path) as fh:
        for r in csv.DictReader(fh):
            try:
                if r.get("exercise_id"):
                    out.append((_date(r["date"]), r["exercise_id"]))
            except (KeyError, ValueError):
                continue
    return out


def addons(rows, start=None, root=ROOT, today=None):
    """{date: [[a, b], [c, d]]}: a ready upper add-on (two supersets) for every day of the schedule from `start` on
    (the athlete, Dec 10, 2026: "make these sessions up each week based on the schedule ... one on the ready each day"; then
    "review/research and have committed to architecture best for these kind of routines and the exersice selection").
    Rule and sources: lift_extras.json `addon`.
    1 Volume led. Each muscle's weekly hard sets so far = sets logged this week before today + the planned main lifts
      from today on (helper muscles count half) + each earlier add-on this week at the share of days it is likely done
      (per_week / 7). The gap to the muscle's target scores it.
    2 Two supersets, each an allowed pair of opposing or non-competing muscles; the best pair first (the bigger gap goes first, TR-61), then the best pair
      sharing no muscle with it. A muscle in yesterday's add-on loses `repeat_penalty_last_day`.
    3 Per muscle, a lift from its fixed short list that fits the day's kit and is not in the day's main session: not
      yesterday's, then picked least this week, then logged longest ago, then the list's own order (long length first).
    4 Never two rack lifts in one superset; never legs."""
    rule = _load(RULE, root)
    ad = rule.get("addon") or {}
    if not ad:
        return {}
    today = today or dt.date.today()
    lib = {e["id"]: e for e in _load("coach/exercises.json", root)["rows"]}
    slots = slot_ids(root)
    targets = dict(ad["targets"])
    try:  # the person's goals set their own targets (profile.json addon_targets; the athlete, Dec 10, 2026)
        targets.update({k: float(v) for k, v in (_load("coach/athlete/profile.json", root).get(ad.get("targets_profile_key", "addon_targets")) or {}).items()
                        if k in targets and isinstance(v, (int, float))})
    except (OSError, ValueError):
        pass
    mus, pool = ad["muscles"], ad["pool"]
    rack = set(ad.get("rack") or [])
    share = float(ad.get("per_week", 2)) / 7
    sets = float(ad.get("sets", 2))
    logs = _log_rows(root)
    last_log = {}
    for d, i in logs:
        last_log[i] = max(last_log.get(i, d), d)
    days = {}
    for r in rows:
        if r.get("kind") == "day" and r.get("date"):
            days.setdefault(r["date"], []).append(r)

    def own(rs):
        return set().union(*[day_lifts(x, slots) for x in rs if x.get("type") == "strength"]) if any(x.get("type") == "strength" for x in rs) else set()

    def add(have, i, n):
        for m, f in (mus.get(i) or {}).items():
            have[m] = have.get(m, 0) + f * n

    def week_base(mon):
        have = {}
        for d, i in logs:
            if mon <= d < min(today, mon + dt.timedelta(days=7)):
                add(have, i, 1)
        for date, rs in days.items():
            d = _date(date)
            if mon <= d < mon + dt.timedelta(days=7) and d >= today:
                for i in own(rs):
                    add(have, i, float((lib.get(i) or {}).get("sets") or 2))
        return have

    out, week, have, prev_m, prev_l, picked = {}, None, {}, set(), set(), {}
    for date in sorted(days):
        d, rs = _date(date), days[date]
        if start is not None and d < start:
            continue
        if monday(d) != week:
            week, have, picked = monday(d), week_base(monday(d)), {}
        title = " ".join(str(x.get("title") or "") for x in rs).lower()
        kit = set(rule["kits"][next((v for k, v in rule["kit_from_title"].items() if k in title), rule["kit_default"])])
        mine = own(rs)

        def lift_for(m, avoid):
            c = [i for i in pool.get(m, []) if i in lib and i not in mine and i not in avoid and not lib[i].get("legs")
                 and set(lib[i].get("needs") or []) <= kit]
            c.sort(key=lambda i: (i in prev_l, picked.get(i, 0), last_log.get(i, dt.date.min), pool[m].index(i)))
            return c[0] if c else None

        def gap(m):
            return targets.get(m, 0) - have.get(m, 0) - (rule["repeat_penalty_last_day"] if m in prev_m else 0)

        blocks, used_m, used_l = [], set(), set()
        for _ in range(int(ad.get("supersets", 2))):
            best = None
            for pr in ad["pairs"]:
                if used_m & set(pr):
                    continue
                ls = []
                for m in pr:
                    i = lift_for(m, used_l | set(ls))
                    if i is None:
                        break
                    ls.append(i)
                if len(ls) < len(pr) or len(rack & set(ls)) > 1:
                    continue
                sc = sum(gap(m) for m in pr)
                if best is None or sc > best[0]:
                    best = (sc, pr, ls)
            if best is None:
                break
            blocks.append(best[2]); used_m |= set(best[1]); used_l |= set(best[2])
        if not blocks:
            continue
        out[date] = blocks
        for i in used_l:
            add(have, i, sets * share)
            picked[i] = picked.get(i, 0) + 1
        prev_m, prev_l = used_m, used_l
    return out


def addon_row(rows, day, root=ROOT):
    """The day's add-on as a Lifts routine (kind lift_lib with a plan), or None. build_dashboard.py appends it."""
    ad = _load(RULE, root).get("addon") or {}
    picks = addons(rows, monday(day), root, today=day).get(day.isoformat())
    if not picks:
        return None
    lib = {e["id"]: e for e in _load("coach/exercises.json", root)["rows"]}
    notes = ad.get("block_notes") or []
    blocks = [{"block": str(n + 1), "label": f"Block {n + 1} · superset", "note": notes[n] if n < len(notes) else ""} for n in range(len(picks))]
    plan = [{"block": str(n + 1), "id": i, "sets": int(ad.get("sets", 2))} for n, blk in enumerate(picks) for i in blk]
    names = "; then ".join(" and ".join(lib[i]["name"] for i in blk) for blk in picks)
    return {"kind": "lift_lib", "id": "addon_day", "order": 0, "date": day.isoformat(),
            "name": f"Add-on for {day.strftime('%a')}, {int(ad.get('minutes', 15))} min",
            "needs": ", ".join(sorted({n for blk in picks for i in blk for n in lib[i].get("needs") or []})).capitalize(),
            "minutes": int(ad.get("minutes", 15)), "busy_minutes": int(ad.get("minutes", 15)),
            "best_for": "Optional, after an easy ride or run, never after a key session; up to 2 a week; never one of the 2 lifts",
            "made_for": day.isoformat(), "lifts": names, "blocks": blocks, "plan": plan}


def off_days(rows, start=None):
    """The first row (lowest order) of every day from `start` on that has no strength row: where `lifts_extra_off` goes."""
    days = {}
    for r in rows:
        if r.get("kind") != "day" or not r.get("date") or (start is not None and _date(r["date"]) < start):
            continue
        days.setdefault(r["date"], []).append(r)
    return [min(rs, key=lambda x: x.get("order", 0)) for d, rs in sorted(days.items())
            if not any(x.get("type") == "strength" for x in rs)]


def main(argv):
    path = os.path.join(ROOT, "coach", "week.json")
    doc = json.load(open(path))
    today = dt.date.today()
    if "--today" in argv:
        today = _date(argv[argv.index("--today") + 1])
    start = monday(today)
    if "--from" in argv:
        start = _date(argv[argv.index("--from") + 1])
    picks = pick(doc["rows"], start)
    for (d, o), v in picks.items():
        print(d, v)
    for d, blk in addons(doc["rows"], start).items():
        print(d, "add-on:", " | ".join(";".join(b) for b in blk))
    if "--write" in argv:
        for r in doc["rows"]:
            k = (r.get("date"), r.get("order", 0))
            if k not in picks or r.get("kind") != "day" or _date(r["date"]) < today:
                continue
            if r.get("type") == "strength":
                r["lifts_extra"] = picks[k]
                r.pop("lifts_extra_off", None)
            else:
                r["lifts_extra_off"] = picks[k]
        with open(path, "w") as fh:
            json.dump(doc, fh, indent=1, ensure_ascii=False)
            fh.write("\n")
        print(f"wrote the lift rows from {today}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
