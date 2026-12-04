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
