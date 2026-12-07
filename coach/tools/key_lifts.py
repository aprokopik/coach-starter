"""Strength tiles (the athlete, Nov 15, 2026). Two parts, both his:

1. Key lifts, one tile each (the athlete: "pick the key strength lifts that a person does. And since we're doing increases in reps per
   set to show progress, those would be the bars. And as you work up in weight, you're going up the new bars or steps."). The
   routine already runs double progression (coach/strength.json: every set to the top of its rep range, then add the load
   step), so the level is the load and the three step bars are the reps: from the bottom of the range to the top on every set.
   One key lift per movement pattern (squat, hinge, push, pull), the loaded exercise the routine has in that slot; a swap keeps
   the tile because the tile is the pattern, not the exercise.
2. The Strength tile ranks a monthly push-up test against adults of the same age band and sex (ACSM push-up test categories;
   the athlete chose "Push-up test plus own lifts" on the card, Nov 15, 2026). Five categories, not percentiles.

Pure functions; catalog.py reads the files.
"""
import json
from datetime import date, timedelta

PATTERNS = (("squat", "lift_squat"), ("hinge", "lift_hinge"), ("push", "lift_push"), ("pull", "lift_pull"))
LOADED = ("lb", "lb_added")

# ACSM push-up test (ACSM's Guidelines for Exercise Testing and Prescription, from the Canadian Standardized Test of Fitness):
# the lowest count of Fair, Good, Very good and Excellent by age band. Men full push-ups, women from the knees. Under 20 reads
# the 20s, 70 and over the 60s.
PUSHUP = {"male": {20: (17, 22, 29, 36), 30: (12, 17, 22, 30), 40: (10, 13, 17, 25), 50: (7, 10, 13, 21), 60: (5, 8, 11, 18)},
          "female": {20: (10, 15, 21, 30), 30: (8, 13, 20, 27), 40: (5, 11, 15, 24), 50: (2, 7, 11, 21), 60: (2, 5, 12, 17)}}
PUSHUP_LABELS = ("Needs improvement", "Fair", "Good", "Very good", "Excellent")
PUSHUP_SRC = "ACSM push-up test categories (ACSM's Guidelines for Exercise Testing and Prescription)"
PUSHUP_DAYS = 62  # a test counts on the tile for two months; the check-in asks for one every month


def _f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _lb(x):
    return f"{x:g}"


def key_lifts(strength_rows, exercises):
    """[(tile key, pattern, lift_ex row)] for the routine's loaded exercise in each key pattern, in PATTERNS order."""
    pat = {r["id"]: r.get("pattern") for r in exercises or [] if r.get("id")}
    ex = sorted((r for r in strength_rows or [] if r.get("kind") == "lift_ex" and r.get("load") in LOADED), key=lambda r: r.get("order", 99))
    out = []
    for p, key in PATTERNS:
        r = next((x for x in ex if pat.get(x.get("id")) == p), None)
        if r:
            out.append((key, p, r))
    return out


def sessions(log_rows, ex_id):
    """{date: [(load, reps)]} for one exercise, from coach/strength_log.csv rows, sets in order."""
    out = {}
    for r in sorted(log_rows or [], key=lambda r: (str(r.get("date")), _f(r.get("set")) or 0)):
        if r.get("exercise_id") != ex_id:
            continue
        reps = _f(r.get("reps"))
        if reps is None:
            continue
        try:
            d = date.fromisoformat(str(r.get("date"))[:10])
        except ValueError:
            continue
        out.setdefault(d, []).append((_f(r.get("load_lb")) or 0.0, reps))
    return out


def load_word(ex, load):
    if ex.get("load") == "lb_added":
        return "Body weight" if not load else f"+{_lb(load)} lb"
    return f"{_lb(load)} lb"


def figure(ex, sess, today):
    """The tile for one key lift from its logged sessions, or None with none logged. Level = the load of the latest session;
    pct = how far its sets have climbed from the bottom of the rep range to the top on every set. Pure."""
    if not sess:
        return None
    d = max(sess)
    sets = sess[d]
    load = max(l for l, _ in sets)
    work = [r for l, r in sets if l == load]
    n, lo, hi = int(ex.get("sets") or len(work) or 1), float(ex.get("lo") or 1), float(ex.get("hi") or ex.get("lo") or 1)
    floor = lo - 1 if hi > lo else max(0.0, lo - 1)
    reps = (work + [floor] * n)[:n]  # a set not done counts as the floor of the range
    pct = max(0.0, min(1.0, sum(min(r, hi) - floor for r in reps) / max(1e-9, n * (hi - floor))))
    step = _f(ex.get("step")) or 5.0
    nxt_load = load_word(ex, load + step)
    short = [(i, int(hi - r)) for i, r in enumerate(reps, 1) if r < hi]
    if not short:
        nxt = f"Every set at {hi:g}: move up to {nxt_load} next time"
    else:
        ks = {k for _i, k in short}
        if len(short) == n and len(ks) == 1:
            k = short[0][1]
            parts = [f"{k} more rep{'s' if k != 1 else ''} on each set"]
        else:
            parts = [f"{k} more on set {i}" for i, k in short]
        nxt = f"{', '.join(parts)} to reach {hi:g} on every set, then {nxt_load}"
    loads = sorted({l for s in sess.values() for l, _ in s})
    first = loads[0]
    top = load + 2 * step
    ladder = []
    x = first
    while x <= top + 1e-9:
        ladder.append(load_word(ex, x))
        x += step
    when = f"{d.strftime('%b')} {d.day}"
    unit = "reps" if ex.get("unit", "reps") == "reps" else ex.get("unit")
    return {"name": ex.get("name") or ex.get("id"), "value": "BW" if ex.get("load") == "lb_added" and not load else (f"+{_lb(load)}" if ex.get("load") == "lb_added" else _lb(load)),
            "unit": "" if ex.get("load") == "lb_added" and not load else "lb", "level": load_word(ex, load), "pct": round(pct, 3), "next": nxt,
            "sub": f"{when}: {' · '.join(f'{r:g}' for r in work)} {unit}, range {lo:g} to {hi:g}",
            "rungs": "|".join(reversed(ladder)), "ladder_label": "Load levels, top first",
            "rule": (f"Your routine's double progression: each level is a load, and its three steps are your reps climbing from {lo:g} to {hi:g} "
                     f"on {'both' if n == 2 else f'all {n}'} sets. Top of the range on every set moves you up {_lb(step)} lb to the next level, unless the session felt Hard: then the same load once more. Your own progress, not a ranking; "
                     "the Push-up test tile ranks you against adults your age."),
            "note": f"Latest session {when}. {len(sess)} session{'s' if len(sess) != 1 else ''} logged on the Lifts tab.",
            "chip": "", "num": load,
            # the opened tile's rep boxes (the athlete picked "Only the reps that count", Nov 15, 2026): one numbered box per rep of the range
            # on each set, filled when done last session, under the goal sentence
            "goal": f"{hi:g} {unit} on {'both sets' if n == 2 else f'all {n} sets' if n > 2 else 'your set'} moves you to {nxt_load}",
            "box_lo": int(lo), "box_hi": int(hi), "box_reps": ",".join(f"{r:g}" for r in reps[:n]), "box_when": when}


# Powerlifting comparison (the athlete, Sprint Review note, Nov 15, 2026: "if I was doing back squat and dead lift ... you would want
# to compare me to powerlifters, but since I'm not we will need some other method. Some users might though"). Only an exercise
# whose library row says norm: powerlifting (barbell back squat, bench press, deadlift: the three competition lifts) is ranked
# against van den Hoek 2024 (coach/norms.json keys pl_squat, pl_bench, pl_deadlift), as estimated best single over body weight
# for the person's sex and age. Everyone else keeps the double progression ladder above (their own progress) and the push-up test.
PL_BANDS = ((12, 17, "12-17"), (18, 35, "18-35"), (36, 59, "36-59"), (60, 79, "60-79"), (80, 200, "80+"))


def pl_band(age):
    for lo, hi, b in PL_BANDS:
        if lo <= age <= hi:
            return b
    return None


def pl_norm(norm_rows, key, sex, age):
    """The norms.json row for this competition lift, sex and age, or None."""
    b = pl_band(age) if age is not None else None
    return next((r for r in norm_rows or [] if r.get("key") == key and r.get("sex") == sex and r.get("age_band") == b), None)


def pl_rank(norm, ratio):
    """(level name, share of the way through it 0..1, next level name or None, ratio needed for it or None, percentile). Pure."""
    import fit_ladder
    import vo2_norms
    p = fit_ladder.percentile(norm, ratio)
    for i, (name, lo, hi) in enumerate(vo2_norms.FIT_BANDS):
        if (lo is None or p >= lo) and (hi is None or p < hi):
            through = 1.0 if hi is None else (0.0 if lo is None and p <= 0 else (p - (lo or 0)) / (hi - (lo or 0)))
            nxt = vo2_norms.FIT_BANDS[i + 1] if i + 1 < len(vo2_norms.FIT_BANDS) else None
            need = fit_ladder.value_at(norm, nxt[1])[0] if nxt else None
            return name, max(0.0, min(1.0, through)), (nxt[0] if nxt else None), need, p
    return None


def pl_figure(fig, ex, sess, norm, bw):
    """Turn a key lift's own progress figure into a powerlifting ranking. fig from figure(); sess its sessions; norm from
    pl_norm; bw the latest body weight in lb. Returns fig unchanged when anything is missing. Pure."""
    if not fig or not norm or not bw:
        return fig
    best = max(l * (1 + r / 30) for s in sess.values() for l, r in s if l)  # Epley, as lift_history.json
    ratio = best / bw
    rk = pl_rank(norm, ratio)
    if not rk:
        return fig
    name, through, nxt, need, p = rk
    import vo2_norms
    more = (need * bw - best) if need else None
    out = dict(fig)
    out.update({"level": name, "pct": round(through, 3),
                "next": f"{more:.0f} lb more on your estimated best single to {nxt}" if nxt else "Top of the scale",
                "rungs": "|".join(n for n, _lo, _hi in reversed(vo2_norms.FIT_BANDS)),
                "ladder_label": f"{norm['population'].split(',')[0].capitalize()}, powerlifters",
                "rule": (f"Where your estimated best single ({best:.0f} lb from your sets, Epley) over your body weight ({bw:.0f} lb), "
                         f"{ratio:.2f} times, sits among {norm['population']}: {norm['source']}. Lifters who compete, not the "
                         "general population, so the middle of this scale is already strong. The 25th and 75th are Estimated. "
                         "Your reps toward the next load still show on the Lifts tab."),
                "chip": f"{ratio:.2f}× body weight", "pl_ratio": round(ratio, 2), "pl_pct": round(p, 1)})
    return out


def pushup_tiers(g):
    """[(label, lowest count)] lowest first for the person's age band and sex, or None with no group."""
    if not g or g.get("sex") not in PUSHUP:
        return None
    lo = int(str(g.get("band", "30-39")).split("-")[0].rstrip("+") or 30)
    tab = PUSHUP[g["sex"]]
    edges = tab[max([a for a in tab if a <= max(20, lo)] or [20])]
    return [(PUSHUP_LABELS[0], 0)] + list(zip(PUSHUP_LABELS[1:], edges))


def pushup_scale(g):
    """The Strength tile's scale for ladders.py (guide ladder with a figure scale), or None with no group. Pure."""
    t = pushup_tiers(g)
    if not t:
        return None
    how = "full push-ups" if g["sex"] == "male" else "push-ups from the knees"
    return {"rungs": [[t[0][0], -10000.0]] + [[lab, float(v)] for lab, v in t[1:]], "unit": "push-ups", "sign": 1,
            "label": f"{g['label'].capitalize()}, ACSM push-up test",
            "rule": (f"Where your push-up count sits among {g['label']}: {PUSHUP_SRC}, {how} to failure without resting. "
                     "Five categories, not percentiles. Your lifts show their own progress on the key lift tiles.")}


def pushup_latest(health_rows, today):
    """(date, count) of the latest push-up test within PUSHUP_DAYS, or None."""
    best = None
    for r in health_rows or []:
        if r.get("kind") != "selftest" or r.get("key") != "pushup":
            continue
        v = _f(r.get("value"))
        try:
            d = date.fromisoformat(str(r.get("date"))[:10])
        except ValueError:
            continue
        if v is None or d > today or d < today - timedelta(days=PUSHUP_DAYS):
            continue
        if best is None or d >= best[0]:
            best = (d, v)
    return best


def pushup_figure(health_rows, today, g):
    """The Strength tile: the latest push-up test with its scale, or a waiting tile that says how to start. Pure."""
    p = pushup_latest(health_rows, today)
    if not p:
        return {"sub": "Take the push-up test in this month's check-in: as many as you can without resting."}
    d, v = p
    return {"value": f"{v:g}", "num": v, "unit": "push-ups", "sub": f"Push-up test, {d.strftime('%b')} {d.day}", "scale": pushup_scale(g),
            "note": f"Push-up test on {d.strftime('%b')} {d.day}. The monthly check-in asks for a new one."}


# alpha strength_levels (the athlete, Nov 16, 2026): slots in health order on the Fitness tab, each a percentile level among everyone
# (strength_norms.py). Squat and hinge are one row; pull and push have a vertical and a horizontal row, each its own level.
SLOTS = (("lift_squat", "squat", "Squat", ((None, ""),)),
         ("lift_hinge", "hinge", "Hinge", ((None, ""),)),
         ("lift_pull", "pull", "Pull", (("vertical", "Vertical"), ("horizontal", "Horizontal"))),
         ("lift_push", "push", "Push", (("horizontal", "Horizontal"), ("vertical", "Vertical"))))
NONE_WORD = {("pull", "vertical"): "No pull-up or pulldown logged yet", ("pull", "horizontal"): "No row logged yet",
             ("push", "vertical"): "No overhead press logged yet", ("push", "horizontal"): "No bench or push-up logged yet",
             ("squat", None): "No squat logged yet", ("hinge", None): "No hinge logged yet"}


def _merge(L, r):
    return {**L, **{k: v for k, v in (r or {}).items() if v not in (None, "")}, "name": L.get("name") or (r or {}).get("name") or L.get("id")}


def slot_lift(strength_rows, exercises, pattern, plane=None):
    """The routine's first exercise in this pattern (and plane), merged over its library row, or None."""
    lib = {r["id"]: r for r in exercises or [] if r.get("id")}
    for r in sorted((r for r in strength_rows or [] if r.get("kind") == "lift_ex"), key=lambda r: r.get("order", 99)):
        L = lib.get(r.get("id")) or {}
        if L.get("pattern") != pattern or (plane and L.get("plane") != plane):
            continue
        return _merge(L, r)
    return None


def slot_candidates(strength_rows, exercises, log_rows, pattern, plane=None):
    """[(exercise, sessions)] for EVERY library exercise in this pattern (and plane) with sets on record, routine or not
    (the athlete, Dec 2, 2026: "I don't want this card to look at only my core lift. It should look at any lifts."). A routine
    exercise keeps its routine fields (rep range, step) merged over the library row."""
    rout = {r.get("id"): r for r in strength_rows or [] if r.get("kind") == "lift_ex"}
    out = []
    for L in exercises or []:
        if not L.get("id") or L.get("pattern") != pattern or (plane and L.get("plane") != plane):
            continue
        ss = sessions(log_rows, L["id"])
        if ss:
            out.append((_merge(L, rout.get(L["id"])), ss))
    return out


def _stage1(r):
    """A row's place among everyone (stage 1), so lifts on different stages compare on one scale."""
    p = r.get("pctl1") if r.get("stage") == 2 else r.get("pctl")
    return p if p is not None else -1.0


def slot_pick(cands, g, bw, age, word, today=None):
    """(exercise, row) for the strongest recent lift among the candidates: only lifts with a session in the last
    strength_norms.WINDOW_DAYS (the stages' 28 day grace) count, else the most recently logged one; among those, the
    highest place among everyone, then the latest session. None with no candidates. Pure."""
    import strength_norms as sn
    if not cands:
        return None
    last = {id(ex): max(ss) for ex, ss in cands}
    ref = today or max(last.values())
    recent = [c for c in cands if (ref - last[id(c[0])]).days <= sn.WINDOW_DAYS] or [max(cands, key=lambda c: last[id(c[0])])]
    rows = [(ex, sn.row(ex, ss, g, bw, age, word), last[id(ex)]) for ex, ss in recent]
    ex, r, _d = max(rows, key=lambda t: (_stage1(t[1]), t[2]))
    return ex, r


ALT_FIELDS = ("value", "unit", "level", "stage", "pct", "next", "when", "why", "pctl", "level1", "pctl1", "cmp", "have")


def slot_figures(strength_rows, exercises, log_rows, g, bw, age, today=None, pins=None, keeps=None):
    """{tile key: figure} for the four slots. Each row reads the strongest recent set of ANY logged exercise in its pattern
    and plane (slot_pick); with nothing logged, the routine's lift says what to log. pins {tile key: {plane or "main": exercise
    id}} (fitness_layout.json field pin, chosen on the tile) holds a row to one lift; it never switches by itself, and when
    another logged lift in that slot now places higher the row carries s<i>_stronger (its name) and s<i>_stronger_id so the
    card can ask to switch (the athlete, Dec 2, 2026), unless keeps {tile key: {plane or "main": exercise id}} says the athlete
    already chose to keep the pick over that lift. s<i>_opts lists every logged lift of the slot, strongest first, for the picker:
    "id|name|level" joined by ";". Flat fields s1_* and s2_* carry each row (the page reads nested fields as text).
    The figure's own level, pct and next are the first row's, so the ladder and the closest-to-a-level card keep working."""
    import strength_norms as sn
    import vo2_norms
    out = {}
    for key, pat, title, planes in SLOTS:
        f = {"name": title, "slot": pat, "what": f"Your best {title.lower()} set as a level among adults your sex, age and body weight; the steps fill as reps climb toward the next level."}
        any_row = False
        for i, (plane, word) in enumerate(planes, 1):
            cands = slot_candidates(strength_rows, exercises, log_rows, pat, plane)
            pick = slot_pick(cands, g, bw, age, word, today)
            pin = ((pins or {}).get(key) or {}).get(plane or "main")
            pinned = next(((ex, ss) for ex, ss in cands if ex.get("id") == pin), None)
            extra = {}
            if pin:
                lib = next((L for L in exercises or [] if L.get("id") == pin), None)
                if pinned or lib:
                    pex = pinned[0] if pinned else _merge(lib, None)
                    prow = sn.row(pex, pinned[1] if pinned else {}, g, bw, age, word)
                    extra = {"pinned": 1}
                    kept = ((keeps or {}).get(key) or {}).get(plane or "main")
                    if pick and pick[0].get("id") not in (pin, kept) and _stage1(pick[1]) > _stage1(prow):
                        extra.update({"stronger": pick[0].get("name"), "stronger_id": pick[0].get("id"), "stronger_level": pick[1].get("level", "")})
                    pick = (pex, prow)
            if len(cands) > 1 or pin:
                ranked = sorted(((ex, sn.row(ex, ss, g, bw, age, word)) for ex, ss in cands), key=lambda t: -_stage1(t[1]))
                extra["opts"] = ";".join(f"{ex.get('id')}|{ex.get('name')}|{r.get('level', '')}" for ex, r in ranked)
                # each logged lift's own figure, so a pick on the tile switches it at once (the athlete, Dec 7, 2026: "Fix now", after
                # his front squat pick waited for the next coach update); the coach's next build confirms it
                extra["alts"] = json.dumps({ex.get("id"): {k: r[k] for k in ALT_FIELDS if r.get(k) not in (None, "")} | {"ex": ex.get("name")}
                                            for ex, r in ranked}, ensure_ascii=False, separators=(",", ":"))
            ex = pick[0] if pick else slot_lift(strength_rows, exercises, pat, plane)
            if not ex:
                what = f"{word.lower()} {pat}" if plane else pat
                r = {"ex": NONE_WORD.get((pat, plane), "Nothing logged yet"), "plane": word, "level": "", "why": f"Log any {what} on the Lifts tab to place it", "none": 1}
            else:
                any_row = True
                r = dict(pick[1]) if pick else sn.row(ex, {}, g, bw, age, word)
                r["id"] = ex.get("id")
            r.update(extra)  # the lift_hist row the opened panel draws its chart from (the athlete, Nov 16, 2026, "Both")
            for k, v in r.items():
                f[f"s{i}_{k}"] = v
        f["s_n"] = len(planes)
        if not any_row:
            f["hide"] = True
        lv = f.get("s1_level") and f or ({"s1_level": f.get("s2_level"), "s1_pct": f.get("s2_pct"), "s1_next": f.get("s2_next")} if f.get("s2_level") else {})
        if lv.get("s1_level"):
            stg = f.get("s1_stage") if f.get("s1_level") else f.get("s2_stage")
            pop = "people who lift" if stg == 2 else "everyone"
            f.update({"level": lv["s1_level"], "pct": lv["s1_pct"], "next": lv["s1_next"],
                      "rungs": "|".join(n for n, _lo, _hi in reversed(vo2_norms.FIT_BANDS)),
                      "ladder_label": f"{(g or {}).get('label', 'Adults').capitalize()}, {pop}",
                      "rule": ("Where your best set sits among adults your sex, age and body weight: stage 1 everyone, lifters or not; "
                               "stage 2 people who lift, unlocked the first time a session reaches Top 20% of everyone. " + sn.SOURCE + ". "
                               "The three steps fill as your reps climb toward the next level.")})
        out[key] = f
    return out


# Health order of the Strength group (the athlete, Nov 16, 2026: "strength as a habit should be number one ... and then squat is number
# two"); the old Lift strength tile gives way to the slots. alpha strength_levels only. The Strength (lifts) tile came back
# as lifts per week (the athlete, Dec 7, 2026, "Fill it with lifts per week", 6.219.0) and is shown when picked, so it is no longer
# left out: leaving it out made the page draw its catalog row, a dash, although the marker had its figure (6.226.1).
STRENGTH_ORDER = ("lifthabit", "lift_squat", "lift_hinge", "lift_pull", "lift_push", "pushup")
STRENGTH_OFF = ("liftbest",)


def strength_order(rows):
    """The dashboard rows with the Strength group's fit_kpi rows re-ranked in health order and the old lift tiles left out."""
    out = []
    for r in rows:
        if r.get("kind") == "fit_kpi" and r.get("key") in STRENGTH_OFF:
            continue
        if r.get("kind") == "fit_kpi" and r.get("key") in STRENGTH_ORDER:
            r = {**r, "rank": STRENGTH_ORDER.index(r["key"]) + 1}
        out.append(r)
    return out


def _shown(ex, x, bw):
    """A reading in the chart's unit: a weighted pull-up as its estimated best single with body weight (lb), a body weight
    move as reps, a loaded lift as its estimated best single (lb). Pure."""
    import strength_norms as sn
    gp = ex.get("gp") or {}
    if gp.get("std") in sn.REPS:
        return bw * (1 + x / 30.0) if ex.get("load") == "lb_added" and bw else x
    return x * float(gp.get("k", 1.0))


def slot_charts(figs, exercises, log_rows, g, bw, age):
    """Rows for the Strength panels' level chart, the same chart as Run pace (alpha strength_chart; the athlete picked option A,
    Dec 2, 2026, renders coach-runs/strength-chart-dec2/): for each placed slot row a page-only marker (section calc, so no
    list or skill picks it up) keyed <tile>_s<i>, with tiers at the real level edges among the row's stage, and one mpt
    point per session (its top set). A row past Trained also gets <tile>_s<i>_e, the edges among everyone, for the Everyone
    coin. Pure."""
    import strength_norms as sn
    import vo2_norms
    lib = {r["id"]: r for r in exercises or [] if r.get("id")}
    bands = vo2_norms.FIT_BANDS
    out = []
    for key, f in figs.items():
        for i in range(1, int(f.get("s_n") or 1) + 1):
            eid, stage = f.get(f"s{i}_id"), int(f.get(f"s{i}_stage") or 1)
            ex = {**(lib.get(eid) or {}), "name": f.get(f"s{i}_ex")}
            std = (ex.get("gp") or {}).get("std")
            if not eid or not f.get(f"s{i}_level") or not std or not g or not g.get("sex") or not bw:
                continue
            ss = sessions(log_rows, eid)
            unit = "reps" if std in sn.REPS and ex.get("load") != "lb_added" else "lb"
            how = ("Dots: each session's best set as an estimated best single" + (", body weight included" if ex.get("load") == "lb_added" else "")
                   if unit == "lb" else "Dots: each session's best set in reps")
            who = (g.get("label") or "adults")
            for suf, stg in (("", stage),) + ((("_e", 1),) if stage >= 2 else ()):
                mk = f"{key}_s{i}{suf}"
                pop = "people who lift" if stg >= 2 else "everyone"
                tiers = []
                for name, lo, hi in bands:
                    vlo = None if lo is None else round(_shown(ex, sn.value_at(lo, std, g["sex"], bw, age, stg), bw), 1)
                    vhi = None if hi is None else round(_shown(ex, sn.value_at(hi, std, g["sex"], bw, age, stg), bw), 1)
                    span = (f"under {vhi:g}" if vlo is None else f"{vlo:g} and up" if vhi is None else f"{vlo:g} to {vhi:g}")
                    pct = (f"under the {round(hi)}th percentile" if lo is None else f"past the {lo:g}th percentile" if hi is None else f"{round(lo)}th to {round(hi)}th percentile")
                    note = f"{span} {unit}: {pct} of {who}, {pop}"
                    tiers.append(f"{name}|{'' if vlo is None else vlo}|{'' if vhi is None else vhi}|{note}|research")
                out.append({"kind": "marker", "section": "calc", "order": 0, "key": mk, "label": ex.get("name") or f.get("name"),  # the chart line names the lift (the athlete, Dec 2, 2026)
                            "value": "", "unit": unit, "sub": "", "status": "", "why": "", "how": how, "ev": "Estimated", "chart": "line", "better": 1,
                            "tiers": ";".join(reversed(tiers)), "basis": "research"})
                for d in sorted(ss):
                    load, reps = sn.top_set(ss[d])
                    out.append({"kind": "mpt", "key": mk, "date": d.isoformat(), "value": round(_shown(ex, sn.reading(ex, load, reps, bw), bw), 1),
                                "extra": f"{sn.load_word(ex, load) or 'BW'} × {reps:g}"})
    return out
