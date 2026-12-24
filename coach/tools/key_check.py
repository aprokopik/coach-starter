"""Key sessions: exactly three every week (the athlete, Nov 3, 2026; rules in coach/engine/KEY-SESSIONS.md), and every week holds its
lift rows (the athlete, Nov 16, 2026), with legs in at least one of them (the athlete, Nov 29, 2026).

The three key sessions are the three things that must happen that week for progress or the right discipline (80/20); a rest
day can be one of them. In coach/week.json a day row is a key session exactly when key is true and pillar is 1, 2 or 3, with
a one-line why. Every week from RULE_FROM on holds exactly one key row for each of 1, 2 and 3. Each block in coach/plan.json
carries three defaults (pillar_n and pillar_n_short), shown on the dashboard until the coach writes the week.

CLI: python3 coach/tools/key_check.py   prints the problems, or "ok". Exit code 1 when there are problems.
"""
import json
import math
import os
import re
import sys
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RULE_FROM = date(2026, 11, 2)  # weeks before this keep what was tagged at the time
# A lift gets its own row (6.36.0): on Nov 13, 2026 a lift lived only in a bike row's notes, so the plan never showed it
LIFT_RULE_FROM = date(2026, 11, 16)
# a title is what the person does, never a scheduling note (the athlete, Nov 21, 2026: "if it doesnt matter dont say", "this feels out of place")
NOTE_RULE_FROM = date(2026, 11, 23)
# a title fits one line of the Today session tile at 375 px, the narrowest title slot (Obsidian review, Nov 29, 2026: titles
# on two lines; Nov 30: a 35 character title still wrapped there, measured: 31 to 34 characters fit), Optional included
TITLE_RULE_FROM = date(2026, 11, 29)
TITLE_MAX = 32
TITLE_NOTE = re.compile(r"any (?:day|time) that (?:fits|day)|\bafter the (?:ride|run|swim|lift)\b|\bbefore or after\b", re.I)
LIFT_WORD = re.compile(r"\blifts?\b", re.I)
# Every week holds its lift rows (the athlete, Nov 16, 2026: "you're not scheduling me for 2 lifts a week, but yet you're saying that
# is critical"). The week of Nov 9 had none and Nov 16 one plus an either-or, because CURRENT-STATE kept lifts out of the rows.
# From the week of LIFTS_FROM, each week needs as many lift rows as the target: the routine's per_week in coach/strength.json
# (the one home), else the profile's strength_minimum_per_week. A strength row counts; so does another row whose title names
# a lift, unless the title offers it as an either-or ("then a lift or an easy run"). A week whose week row carries
# lifts_exception (one line why: recover, taper, race, illness) is exempt.
LIFTS_FROM = date(2026, 11, 23)
EITHER_OR = re.compile(r"\bor\b", re.I)
# Where lifts rank in a short week (the athlete's choice, Nov 16, 2026: both lifts rank with the key sessions while weight comes off).
# layers). Baseline for everyone: lifts outrank easy volume (RULES.md minimum week). Scenario layer: a dated period in
# coach/plan.json carrying lift_rank "key" (every deficit period must carry it, so muscle is held while weight comes off) makes
# lifts rank with the three key sessions: a week inside it may only fall short for a reason that also stops key work.
# Block layer: the block brief's lift goal is per_week times the block's weeks.
# Legs every week (the athlete, Nov 29, 2026, option A; RULES 4 "Legs near key sessions"): from Nov 23 to Nov 29 every lift row
# was upper body only, because the 48 h rule dropped legs instead of moving them and nothing counted leg slots. From the
# week of LEGS_FROM, each week needs one strength row whose slots include a leg slot (a lift_ex with legs true in
# coach/strength.json; a row with no `lifts` runs the full routine). A week without one carries `legs_exception` naming
# its reason and an end date ("until YYYY-MM-DD"), so legs never stay off by default.
LEGS_FROM = date(2026, 11, 30)
EXTRA_FROM = date(2026, 11, 30)  # Time for more varies by day (6.187.0)
EXTRA_ALL_FROM = date(2026, 12, 7)  # and every lift day has a list (6.187.1)
EXTRA_OFF_FROM = date(2026, 12, 7)  # and every day with no lift has `lifts_extra_off` (6.193.3)
# Lift days apart (the athlete, Dec 14, 2026: "my lifts are too close to each other for optimal gains ... typically not back to
# back, since we do mostly full body"; then "I think its ok to have back to back if different parts of the body but not if
# its the only two sessions that week"). Dec 9, 10 and 11 were three lift days in a row and Dec 16 and 17 were planned back
# to back. From SPACING_FROM, two lift rows on consecutive dates (Sunday to Monday too) are a problem when they load the
# same part of the body (legs or upper body; the full routine loads both), or when they are the week's only two lift rows,
# unless the later row carries `spacing_exception` with its one-line reason (RULES 4, "Lift days apart").
SPACING_FROM = date(2026, 12, 14)
UNTIL = re.compile(r"until (\d{4}-\d{2}-\d{2})")
HARD_STOP = re.compile(r"\b(ill|illness|sick|injur\w*|pain|recover\w*|taper|race)\b", re.I)


def _load(path):
    with open(os.path.join(ROOT, path)) as fh:
        return json.load(fh).get("rows", [])


def d(s):
    return date.fromisoformat(str(s)[:10])


def monday(day):
    return day - timedelta(days=day.weekday())


def defaults(block):
    """The block's three default key sessions: [{n, text, short}]."""
    return [{"n": n, "text": block.get(f"pillar_{n}"), "short": block.get(f"pillar_{n}_short")} for n in (1, 2, 3)]


def counts_as_lift(r):
    if r.get("type") == "strength":
        return True
    t = r.get("title") or ""
    return bool(LIFT_WORD.search(t)) and not EITHER_OR.search(t)


def _routine_parts(rid, root=ROOT):
    """Body parts a saved routine (coach/my_routines.json) loads, from coach/exercises.json legs; unknown ids count as upper."""
    try:
        routines = _load_at(root, "coach/my_routines.json")
        ex = {r.get("id"): r for r in _load_at(root, "coach/exercises.json")}
    except FileNotFoundError:
        return {"legs", "upper"}
    plan = next((r.get("plan") or [] for r in routines if r.get("id") == rid), None)
    if not plan:
        return {"legs", "upper"}
    return {"legs" if (ex.get(p.get("id")) or {}).get("legs") else "upper" for p in plan}


def _load_at(root, path):
    with open(os.path.join(root, path)) as fh:
        return json.load(fh).get("rows", [])


def lift_parts(r, legs, root=ROOT):
    """legs and/or upper: the full routine loads both; `lifts` slots by their legs flag; a saved routine by its exercises;
    a lift named only in another row's title is not known, so it counts as both."""
    if r.get("type") != "strength":
        return {"legs", "upper"}
    if r.get("routine"):
        return _routine_parts(r["routine"], root)
    lifts = r.get("lifts")
    if not lifts:
        return {"legs", "upper"}
    slots = {x.strip() for x in str(lifts).split(";") if x.strip()}
    return {"legs" if x in legs else "upper" for x in slots} or {"legs", "upper"}


def spacing_problems(week_rows, legs=frozenset(), root=ROOT):
    """Lift days apart (RULES 4): back to back lift days only when they load different parts of the body and are not the
    week's only two lift rows."""
    rows = [r for r in week_rows if r.get("kind") == "day" and r.get("date") and counts_as_lift(r)
            and d(r["date"]) >= SPACING_FROM - timedelta(days=1)]
    by_day = {}
    for r in rows:
        by_day.setdefault(d(r["date"]), []).append(r)
    all_lifts = [r for r in week_rows if r.get("kind") == "day" and r.get("date") and counts_as_lift(r)]
    out = []
    for day in sorted(by_day):
        prev = day - timedelta(days=1)
        if day < SPACING_FROM or prev not in by_day:
            continue
        if any(str(r.get("spacing_exception") or "").strip() for r in by_day[day]):
            continue
        a = set().union(*(lift_parts(r, legs, root) for r in by_day[prev]))
        b = set().union(*(lift_parts(r, legs, root) for r in by_day[day]))
        where = f"{day.isoformat()} {by_day[day][0].get('title')!r}"
        if a & b:
            out.append(f"{where}: a lift the day after another lift on the same part of the body ({', '.join(sorted(a & b))}); "
                       "move it so those lifts sit about 48 h apart, or give the row a spacing_exception with the reason")
            continue
        if monday(prev) == monday(day):
            n = sum(1 for r in all_lifts if monday(d(r["date"])) == monday(day))
            if n <= 2:
                out.append(f"{where}: the week's only two lifts sit back to back; spread them through the week, or give "
                           "the row a spacing_exception with the reason")
    return out


def lift_target(root=ROOT):
    """Lift sessions a week: coach/strength.json lift_routine per_week, else the profile's strength_minimum_per_week, else 0."""
    for path, pick in (("coach/strength.json", lambda j: next((r.get("per_week") for r in j.get("rows", []) if r.get("kind") == "lift_routine"), None)),
                       ("coach/athlete/profile.json", lambda j: j.get("strength_minimum_per_week"))):
        f = os.path.join(root, path)
        if os.path.exists(f):
            with open(f) as fh:
                v = pick(json.load(fh))
            try:
                if v not in (None, ""):
                    return float(v)
            except (TypeError, ValueError):
                pass
    return 0


def leg_slots(root=ROOT):
    """Slots of the current routine that load the legs (coach/strength.json lift_ex legs true)."""
    f = os.path.join(root, "coach/strength.json")
    if not os.path.exists(f):
        return set()
    with open(f) as fh:
        return {r["ex"] for r in json.load(fh).get("rows", []) if r.get("kind") == "lift_ex" and r.get("legs") and r.get("ex")}


def has_legs(r, legs):
    if r.get("type") != "strength":
        return False
    lifts = r.get("lifts")
    if not lifts:
        return True  # the full routine
    return bool({x.strip() for x in str(lifts).split(";")} & legs)


def legs_problems(week_rows, legs):
    """A week from LEGS_FROM with lift rows and no leg slots needs legs_exception with an end date."""
    if not legs:
        return []
    days = [r for r in week_rows if r.get("kind") == "day" and r.get("date")]
    wrow = {r["week_start"]: r for r in week_rows if r.get("kind") == "week" and r.get("week_start")}
    weeks = sorted(set(wrow) | {monday(d(r["date"])).isoformat() for r in days})
    out = []
    for wk in weeks:
        mon = d(wk)
        if mon < LEGS_FROM:
            continue
        w = wrow.get(wk, {})
        exc = str(w.get("legs_exception") or "").strip()
        if exc:
            m = UNTIL.search(exc)
            if not m:
                out.append(f"week of {wk}: legs_exception needs an end date (\"until YYYY-MM-DD\"), not {exc!r}")
            continue
        if str(w.get("lifts_exception") or "").strip():
            continue
        rows = [r for r in days if mon <= d(r["date"]) <= mon + timedelta(days=6) and r.get("type") == "strength"]
        if rows and not any(has_legs(r, legs) for r in rows):
            out.append(f"week of {wk}: no lift with legs (RULES 4: legs move to the lift farthest from the hard keys, never drop; "
                       "or give the week row a legs_exception with the reason and \"until YYYY-MM-DD\")")
    return out


# One day type per lift day (the athlete, Dec 23, 2026: "Fix", after the Dec 23 lift listed Day A and Day B lifts at once and the
# Lifts tab, which opens one day type, hid T-bar row and face pulls). From LIFT_DAY_FROM, a strength row on the main
# routine (no `routine`) names `lift_day`, a key of the routine's days, and every slot in `lifts` and `lifts_busy` is one of
# that day's slots. The page opens the named day type (lifts.js dayOf).
LIFT_DAY_FROM = date(2026, 12, 24)


def lift_days(root=ROOT):
    """{day key: set of slots} from coach/strength.json lift_routine days; {} when the routine has no day types."""
    try:
        rows = _load_at(root, "coach/strength.json")
    except FileNotFoundError:
        return {}
    rt = next((r for r in rows if r.get("kind") == "lift_routine"), {})
    return {x["key"]: set(x.get("ex") or []) for x in rt.get("days") or [] if x.get("key")}


def lift_day_problems(week_rows, days):
    if not days:
        return []
    out = []
    for r in week_rows:
        if r.get("kind") != "day" or r.get("type") != "strength" or r.get("routine") or not r.get("date") or d(r["date"]) < LIFT_DAY_FROM:
            continue
        where, k = f"{r['date']} {r.get('title', 'lift')}", r.get("lift_day")
        if k not in days:
            out.append(f"{where}: name lift_day, one of {', '.join(sorted(days))} (the Lifts tab opens one day type)")
            continue
        for f in ("lifts", "lifts_busy"):
            bad = [x for x in (y.strip() for y in str(r.get(f) or "").split(";")) if x and x not in days[k]]
            if bad:
                out.append(f"{where}: {f} {';'.join(bad)} not in the {k} day; the Lifts tab would hide them")
    return out


HARD_INTENSITY = ("hard", "quality", "test", "race")
# Every day row's intensity is one of these (6.193.2): the dashboard's Effort mix ring (app.js PLAN_EFFORT, RULES.md 4
# "Planned effort mix") counts the plan by them, and an unknown word counted easy and read "estimated" for a whole week.
INTENSITIES = ("rest", "easy", "long", "recovery", "steady", "quality", "hard", "race", "test")


def intensity_problems(week_rows):
    return [f"{r.get('date')}: intensity {r.get('intensity')!r} is not one of {', '.join(INTENSITIES)} (the Effort mix ring cannot count it)"
            for r in week_rows if r.get("kind") == "day" and str(r.get("intensity") or "") not in INTENSITIES]


def _topup_params(root=ROOT):
    try:
        with open(os.path.join(root, "coach/engine/schemas.json")) as f:
            sc = json.load(f)
    except (OSError, ValueError):
        sc = {}
    return int(sc.get("topup_window_days", 3)), int(sc.get("topup_clear_before_hard_h", 48)), int(sc.get("topup_per_week", 1))


def topup_problems(week_rows, legs, root=ROOT):
    """RULES 5 bounded top-up (6.186.0; the athlete picked option B, Dec 1, 2026): a row with `topup_from` carries part of a
    short key session's dose. It must follow a key session within the window, not be a key itself, keep clear of the
    next hard session, share no day with leg lifting, and be the week's only one."""
    window, clear_h, per_week = _topup_params(root)
    days = [r for r in week_rows if r.get("kind") == "day" and r.get("date")]
    out, per = [], {}
    for r in days:
        src = str(r.get("topup_from") or "").strip()
        if not src:
            continue
        day = d(r["date"])
        tag = f"{r['date']} {r.get('title', '')!r}"
        per.setdefault(monday(day), []).append(tag)
        try:
            sday = d(src)
        except ValueError:
            out.append(f"{tag}: topup_from {src!r} is not a date")
            continue
        if not any(x["date"] == src and x.get("key") for x in days):
            out.append(f"{tag}: topup_from {src} has no key session that day (RULES 5)")
        if not 0 < (day - sday).days <= window:
            out.append(f"{tag}: a top-up comes within {window} days after the short session (RULES 5)")
        if r.get("key"):
            out.append(f"{tag}: a top-up rides on a non-key session's strong-day option, never a key (RULES 5)")
        for x in days:
            gap = (d(x["date"]) - day).days
            if x is not r and str(x.get("intensity")) in HARD_INTENSITY and 0 <= gap and gap * 24 < clear_h:
                out.append(f"{tag}: {x['date']} {x.get('title', '')!r} is hard within {clear_h} h (RULES 5)")
            if gap == 0 and has_legs(x, legs):
                out.append(f"{tag}: never on a day with leg lifting (RULES 5)")
    for wk, tags in per.items():
        if len(tags) > per_week:
            out.append(f"week of {wk.isoformat()}: {len(tags)} top-ups, at most {per_week} (RULES 5): " + "; ".join(tags))
    return out


def problems(plan_rows, week_rows, target=0):
    """target: lift rows a week (main passes lift_target()); 0 skips the lift count."""
    blocks = [b for b in plan_rows if b.get("kind") == "block"]
    days = [r for r in week_rows if r.get("kind") == "day" and r.get("date")]
    weeks = sorted({r["week_start"] for r in week_rows if r.get("kind") == "week" and r.get("week_start")} |
                   {monday(d(r["date"])).isoformat() for r in days})
    out = []
    for b in blocks:  # every block names its three defaults
        for p in defaults(b):
            if not p["text"] or not p["short"]:
                out.append(f"{b['key']}: pillar_{p['n']} needs both pillar_{p['n']} and pillar_{p['n']}_short")
    for r in days:  # key and pillar together, pillar 1 to 3, a why on current weeks
        key, pil = bool(r.get("key")), r.get("pillar")
        where = f"{r['date']} {r.get('title')!r}"
        if key and pil in (None, ""):
            out.append(f"{where}: key without a pillar number (1, 2 or 3)")
        elif pil not in (None, "") and not key:
            out.append(f"{where}: pillar {pil} without key true")
        elif key and str(pil) not in ("1", "2", "3"):
            out.append(f"{where}: pillar must be 1, 2 or 3")
        elif key and d(r["date"]) >= RULE_FROM and not str(r.get("why") or "").strip():
            out.append(f"{where}: key session needs a one-line why")
        if (d(r["date"]) >= LIFT_RULE_FROM and r.get("type") != "strength" and not LIFT_WORD.search(r.get("title") or "")
                and LIFT_WORD.search(r.get("detail") or "")):
            out.append(f"{where}: a lift is named only in the detail; give it its own strength row or name it in the title")
        shown = str(r.get("title") or "")
        if d(r["date"]) >= TITLE_RULE_FROM and len(shown) > TITLE_MAX:
            out.append(f"{where}: title is {len(shown)} characters; keep it to {TITLE_MAX} so it fits one line (details go in the detail)")
        if d(r["date"]) >= NOTE_RULE_FROM and TITLE_NOTE.search(r.get("title") or ""):
            out.append(f"{where}: drop the scheduling note from the title (order only when it matters goes in the detail)")
    exc = {r["week_start"]: r.get("lifts_exception") for r in week_rows if r.get("kind") == "week" and r.get("week_start")}
    fuel = [r for r in plan_rows if r.get("kind") == "fuel"]
    for r in fuel:  # a deficit period ranks lifts with the key sessions
        if r.get("mode") in ("deficit", "recovery_deficit") and r.get("lift_rank") != "key":
            out.append(f"{r.get('key')}: a deficit period needs lift_rank \"key\" (lifts hold muscle while weight comes off)")
    for wk in weeks:  # the week's lifts are on the calendar
        mon = d(wk)
        why = str(exc.get(wk) or "").strip()
        ranked = any(r.get("lift_rank") == "key" and d(r["start"]) <= mon + timedelta(days=6) and d(r["end"]) >= mon for r in fuel)
        if why and ranked and not HARD_STOP.search(why) and target and mon >= LIFTS_FROM:
            out.append(f"week of {wk}: lifts rank with the key sessions in this period; lifts_exception needs illness, injury, "
                       "pain, recovery, taper or a race, not {!r}".format(why))
            continue
        if not target or mon < LIFTS_FROM or why:
            continue
        n = sum(1 for r in days if mon <= d(r["date"]) <= mon + timedelta(days=6) and counts_as_lift(r))
        if n < target:
            out.append(f"week of {wk}: {n} lift row{'s' if n != 1 else ''}, the target is {target:g} a week "
                       "(add strength rows on days that fit, or give the week row a lifts_exception with the reason)")
    for wk in weeks:  # exactly three per week
        mon = d(wk)
        if mon < monday(RULE_FROM):
            continue
        rows = [r for r in days if r.get("key") and mon <= d(r["date"]) <= mon + timedelta(days=6)]
        for n in (1, 2, 3):
            hits = [r for r in rows if str(r.get("pillar")) == str(n)]
            if len(hits) != 1:
                out.append(f"week of {wk}: key session {n} appears {len(hits)} times (needs exactly 1)")
    return out


# More info follows the Min, Plan or Max pick (the athlete, Nov 30, 2026: "it's a different workout"; Dec 1: "These still arent
# changing the more info data when toggling min/plan/max"). The page shows the picked size's own text, so every session row of
# a written week (not a pencilled one) from SAY_RULE_FROM carries min_say, plan_say and max_say for each size it offers
# (fallback_minutes, minutes, upper_minutes over 0) and a `how` line, with no planning notes in them: no replan
# stamps, no dates (the athlete, Dec 1: the "Detail: the athlete, Nov 30 ..." line should never show). Any thread that edits week.json is
# held to it: safe_push.py runs this check on every push that changes the week.
SAY_RULE_FROM = date(2026, 12, 1)
SAY_SIZES = (("fallback_minutes", "min_say", "Min"), ("minutes", "plan_say", "Plan"), ("upper_minutes", "max_say", "Max"))
SAY_NOTE = re.compile(r"\b(?:replanned|pencilled)\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b", re.I)


def _mins(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def size_text_problems(week_rows):
    """Each size a session offers has its own More info text (min_say, plan_say, max_say) and a how line, free of planning notes."""
    pencilled = {r["week_start"] for r in week_rows if r.get("kind") == "week" and r.get("status") == "pencilled" and r.get("week_start")}
    out = []
    for r in week_rows:
        if r.get("kind") != "day" or not r.get("date") or r.get("type") == "rest" or d(r["date"]) < SAY_RULE_FROM:
            continue
        if monday(d(r["date"])).isoformat() in pencilled:
            continue
        where = f"{r['date']} {r.get('title')!r}"
        capped = _mins(r.get("upper_minutes")) <= _mins(r.get("minutes"))  # Max = Plan: the page greys Max, so no max_say
        miss = [f"{say} ({lab})" for mins, say, lab in SAY_SIZES if _mins(r.get(mins)) > 0 and not (capped and say == "max_say")
                and not str(r.get(say) or "").strip()]
        if miss:
            out.append(f"{where}: More info needs {', '.join(miss)}: the workout steps for that size, joined by ' · '")
        if not str(r.get("how") or "").strip():
            out.append(f"{where}: More info needs how: up to three short tips that hold for every size")
        for f in ("min_say", "plan_say", "max_say", "how"):
            m = SAY_NOTE.search(str(r.get(f) or ""))
            if m:
                out.append(f"{where}: {f} holds a planning note ({m.group(0)!r}); replans and dates stay in detail")
    return out


# A real Max (the athlete, Dec 14, 2026: "you having been giving me much max increases and most land at same as plan"; picked C,
# "Coach writes a real Max"). RULES 5.4: on easy, recovery, steady and long sessions the strong-day bound is real, about
# strong_day_extra_pct (10 to 25%) more easy time with the stop inside the session; on hard, quality, test and race sessions
# Max stays equal to Plan and the page greys it ("Plan is the top today"). A Max that only copies Plan carries no max_say.
# A row that must stay capped on an easy day says why in `max_exception`. Checked on written weeks from MAX_RULE_FROM.
MAX_RULE_FROM = date(2026, 12, 15)
MAX_REAL = ("easy", "recovery", "steady", "long")


# Wider easy day Max (the athlete, Dec 16, 2026: "I think you are being a little too protective of me and for easy days i think
# having a bigger band for max if im feeling good has low down side"; then "yes" to the proposal): on easy, recovery and long
# sessions Max is the profile's `easy_max.extra_pct` (25 to 50%) more time than Plan, each end rounded to 5 min (down for
# the floor, up for the ceiling). A capped easy day needs a reason the profile's `easy_max.cap_reasons` names (pain,
# illness, a red readiness day, the day before a test or race, a hard time limit); tiredness or a long session the day
# before is not one, since the stop line in `how` handles that. Checked on written weeks from EASY_MAX_FROM.
EASY_MAX_FROM = date(2026, 12, 17)
EASY_MAX = ("easy", "recovery", "long")


def easy_max_band(root=ROOT):
    """The profile's easy day Max band {extra_pct: [lo, hi], cap_reasons: [...]}; no field means the plain RULES 5.4 check."""
    try:
        with open(os.path.join(root, "coach/athlete/profile.json")) as fh:
            f = json.load(fh).get("easy_max") or {}
    except (OSError, ValueError):
        return {}
    return f if isinstance(f, dict) else {}


def max_problems(week_rows, band=None):
    """Easy, recovery, steady and long sessions carry a Max above Plan; a Max equal to Plan never copies Plan's text.
    With the profile's band: easy, recovery and long Max sits inside it, and a capped one names an allowed reason."""
    pencilled = {r["week_start"] for r in week_rows if r.get("kind") == "week" and r.get("status") == "pencilled" and r.get("week_start")}
    band = band or {}
    pct = band.get("extra_pct") or []
    reasons = [str(x).lower() for x in band.get("cap_reasons") or []]
    out = []
    for r in week_rows:
        if r.get("kind") != "day" or not r.get("date") or r.get("type") == "rest" or d(r["date"]) < MAX_RULE_FROM:
            continue
        if monday(d(r["date"])).isoformat() in pencilled:
            continue
        where, plan, up = f"{r['date']} {r.get('title')!r}", _mins(r.get("minutes")), _mins(r.get("upper_minutes"))
        if plan <= 0:
            continue
        exc = str(r.get("max_exception") or "").strip()
        if r.get("intensity") in MAX_REAL and up <= plan and not exc:
            out.append(f"{where}: {r.get('intensity')} session with Max {up:g} min, not above Plan {plan:g}; write a real Max "
                       f"(RULES 5.4) or say why in max_exception")
        if up and up <= plan and str(r.get("max_say") or "").strip():
            out.append(f"{where}: Max equals Plan, so drop max_say (the page greys Max: Plan is the top today)")
        if r.get("intensity") not in EASY_MAX or d(r["date"]) < EASY_MAX_FROM:
            continue
        if exc and reasons and not any(re.search(r"\b" + re.escape(w), exc.lower()) for w in reasons):
            out.append(f"{where}: max_exception {exc!r} names no allowed reason ({', '.join(reasons)}); "
                       f"tiredness is handled by the stop line in how, not by capping Max (profile easy_max)")
        if len(pct) == 2 and not exc:
            lo, hi = 5 * math.floor(plan * (1 + pct[0] / 100) / 5), 5 * math.ceil(plan * (1 + pct[1] / 100) / 5)
            if not lo <= up <= hi:
                out.append(f"{where}: Max {up:g} min is outside the easy day band {lo:g} to {hi:g} min "
                           f"({pct[0]:g} to {pct[1]:g}% over Plan {plan:g}, profile easy_max)")
    return out


def brief_problems(brief_rows, target):
    """The block brief's lift goal is the routine's per_week times the block's full weeks (one home: strength.json)."""
    out = []
    if not target:
        return out
    briefs = {r.get("block_key"): r for r in brief_rows if r.get("kind") == "brief"}
    for k in brief_rows:
        b = briefs.get(k.get("block_key"))
        if k.get("kind") != "brief_kpi" or k.get("key") != "lifts" or not b or not k.get("count_target"):
            continue
        if d(b["start"]) < LIFTS_FROM:  # briefs set before the rule keep what was agreed (Base: 12 = 2 x 6)
            continue
        want = round(target * ((d(b["end"]) - d(b["start"])).days + 1) // 7)
        if int(k["count_target"]) != want:
            out.append(f"{k['block_key']}: brief lift goal {k['count_target']} but {target:g} a week over the block is {want}")
    return out


def today_title_problems(today):
    """The check-in's workout_title is held to the same one row limit as a session title (the athlete, Nov 29, 2026: "keep it
    shorter and not run off ... more detail can be added in the more info section"); detail goes in the detail fields."""
    if not isinstance(today, dict):
        return []
    t = str(today.get("workout_title") or "")
    if today.get("date") and d(today["date"]) >= TITLE_RULE_FROM and len(t) > TITLE_MAX:
        return [f"today.json workout_title is {len(t)} characters; keep it to {TITLE_MAX} so it fits one line (details go in More info)"]
    return []


def extra_problems(week_rows):
    """Time for more varies by day (6.187.0; the athlete, Dec 2, 2026: "The 3 options for additional exercises has no variation
    between them"): from the week of EXTRA_FROM, two lift rows in one week never carry the same `lifts_extra`, and from the week of EXTRA_ALL_FROM every lift row has one. Write them
    with `python3 coach/tools/lift_extras.py --write` (rule: coach/engine/lift_extras.json)."""
    out, seen = [], {}
    for r in week_rows:
        if r.get("kind") != "day" or r.get("type") != "strength":
            continue
        wk = d(r["date"]) - timedelta(days=d(r["date"]).weekday())
        if wk < EXTRA_FROM:
            continue
        if not str(r.get("lifts_extra") or "").strip():
            # 6.187.1: every lift day offers Time for more, so a new or pencilled row the weekly run writes gets its list
            if wk >= EXTRA_ALL_FROM:
                out.append(f"{r['date']}: lift row has no lifts_extra; run coach/tools/lift_extras.py --write")
            continue
        key = (wk, " ".join(str(r["lifts_extra"]).split()))
        if key in seen:
            out.append(f"{r['date']}: lifts_extra repeats {seen[key]}'s; run coach/tools/lift_extras.py --write so each lift day differs")
        else:
            seen[key] = r["date"]
    # 6.193.3 (the athlete, Dec 4, 2026, Lifts tab on a ride day: "Why nothing here?"): a day with no lift row still offers Time for
    # more lifts when he lifts anyway, from `lifts_extra_off` on the day's first row
    days = {}
    for r in week_rows:
        if r.get("kind") == "day" and r.get("date"):
            days.setdefault(r["date"], []).append(r)
    for dd, rs in sorted(days.items()):
        wk = d(dd) - timedelta(days=d(dd).weekday())
        if wk < EXTRA_OFF_FROM or any(r.get("type") == "strength" for r in rs):
            continue
        if not any(str(r.get("lifts_extra_off") or "").strip() for r in rs):
            out.append(f"{dd}: no lift that day and no lifts_extra_off; run coach/tools/lift_extras.py --write")
    return out


# Every swim is at least the full race swim (the athlete, Dec 5, 2026: "If im swimming im never going to want to do just 30-35 min
# since i need to pay for pool access. Ill want to do minimum full distance practice"). The Dec 6 swim was written as a 30 min
# technique swim with a 20 min Min because nothing held a swim's size: it was sized like any easy add-on. From SWIM_FLOOR_FROM a
# swim row's Min and Plan minutes reach the profile's `swim_minimum.minutes`, any yards its size texts name reach
# `swim_minimum.yd`, and no other row offers a swim as an either-or (a swim gets its own row at full size). The profile is the
# one home; no field means no floor (the kit's default).
SWIM_FLOOR_FROM = date(2026, 12, 6)
SWIM_WORD = re.compile(r"\bswim", re.I)
YARDS = re.compile(r"(\d[\d,]*)\s*yd\b", re.I)


def swim_floor(root=ROOT):
    try:
        with open(os.path.join(root, "coach/athlete/profile.json")) as fh:
            f = json.load(fh).get("swim_minimum") or {}
    except (OSError, ValueError):
        return {}
    return f if isinstance(f, dict) else {}


def swim_problems(week_rows, floor):
    """A swim is never a short visit: Min and Plan reach the floor's minutes, and named yards reach its yards."""
    out = []
    mins, yd = _mins(floor.get("minutes")), _mins(floor.get("yd"))
    if not (mins or yd):
        return out
    for r in week_rows:
        if r.get("kind") != "day" or not r.get("date") or d(r["date"]) < SWIM_FLOOR_FROM:
            continue
        where = f"{r['date']} {r.get('title')!r}"
        if r.get("type") != "swim":
            if r.get("type") not in ("race", "test") and SWIM_WORD.search(str(r.get("title") or "")):
                out.append(f"{where}: offers a swim inside another session; a swim gets its own row at full size (profile swim_minimum)")
            continue
        for f, lab in (("fallback_minutes", "Min"), ("minutes", "Plan")):
            if mins and 0 < _mins(r.get(f)) < mins:
                out.append(f"{where}: {lab} is {_mins(r.get(f)):g} min; every swim is at least {mins:g} min (profile swim_minimum)")
        for f in ("title", "min_say", "plan_say", "max_say"):
            named = [_mins(m.group(1).replace(",", "")) for m in YARDS.finditer(str(r.get(f) or ""))]
            if yd and named and max(named) < yd:  # the largest number is the session total; set pieces may be smaller
                out.append(f"{where}: {f} tops out at {max(named):,.0f} yd; every swim is at least {yd:,.0f} yd (profile swim_minimum)")
    return out


def main():
    t = lift_target()
    probs = problems(_load("coach/plan.json"), _load("coach/week.json"), t)
    probs += legs_problems(_load("coach/week.json"), leg_slots())
    probs += topup_problems(_load("coach/week.json"), leg_slots())
    probs += spacing_problems(_load("coach/week.json"), leg_slots())
    probs += size_text_problems(_load("coach/week.json"))
    probs += max_problems(_load("coach/week.json"), easy_max_band())
    probs += extra_problems(_load("coach/week.json"))
    probs += intensity_problems(_load("coach/week.json"))
    probs += swim_problems(_load("coach/week.json"), swim_floor())
    probs += lift_day_problems(_load("coach/week.json"), lift_days())
    import targets  # 6.234.0: every cardio size has a heart rate zone, every ride size an FTP target (the athlete, Dec 10, 2026)
    probs += targets.problems(_load("coach/week.json"))
    if os.path.exists(os.path.join(ROOT, "coach/block_briefs.json")):
        probs += brief_problems(_load("coach/block_briefs.json"), t)
    probs += today_title_problems(_load("coach/today.json") if os.path.exists(os.path.join(ROOT, "coach/today.json")) else {})
    import drift_check  # 6.173.0: lighter weeks name a reason (RULES 3); replaced decisions name their sweep
    probs += drift_check.problems()
    print("\n".join(probs) if probs else "ok")
    sys.exit(1 if probs else 0)


if __name__ == "__main__":
    main()
