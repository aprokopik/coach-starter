#!/usr/bin/env python3
"""90 day no sweat challenge: daily push-ups, a pull, and lateral raises (alpha micro_challenge, 6.243.0).

the athlete, Dec 15, 2026: "Lets start this as a 90 day challenge and give me a card on today to input. It should drive me to
what to do. Each day and check each when complete"; earlier in the same thread: "I would want to not sweat and do it very
quickly". The rules (profile.json `micro_challenge`, LIBRARY rule map row "90 day no sweat challenge"):
- every day from `start` for `days` days, except lift days (a week.json day row whose type is in `off_types`)
- the first day, and any day `test_every_days` or more after the last test, is a test day: one all out set of each test
  move, typed on the card; the test sets the daily targets
- other days are check days: each move shows its reps and the athlete only ticks it done (no reps typed; the athlete: "i should not
  enter extra reps")
- a move with `test` aims for pct of the last test, never closer than `rir` reps to it, at least 1; a move with `reps`
  is fixed; a move with `alt` takes turns day by day (pull-ups one day, inverted rows the next, for the right elbow)
- tiers on the habit ladder (3 days Grey, 3 weeks Silver, 3 months Gold) once the day is reached with at least
  `keep_pct` percent of the active days done

The page saves one store document a day:
    micro_log/<YYYY-MM-DD> {date, done: [move ids], test: {pushup: n, pullup: n}, saved_at}
This tool copies it into coach/micro_log.csv (newer saved_at wins) and writes the coach.json rows the card reads.

Usage (from the repo root):
  python3 coach/tools/micro.py ingest <store-list.json>   copy micro_log store documents
  python3 coach/tools/micro.py today [YYYY-MM-DD]          print the day's card as the page would show it
"""
import csv
import json
import os
import sys
from datetime import date, timedelta

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
PATH = "coach/micro_log.csv"
FIELDS = ["date", "done", "test_pushup", "test_pullup", "saved_at"]
TEST_IDS = ["pushup", "pullup"]  # micro_log.csv columns; profile tests outside this list are not stored


def config(root=ROOT):
    try:
        with open(os.path.join(root, "coach/athlete/profile.json")) as fh:
            return json.load(fh).get("micro_challenge") or None
    except FileNotFoundError:
        return None


def read(path):
    if not os.path.exists(path):
        return []
    with open(path, newline="") as fh:
        return [{k: (r.get(k) or "") for k in FIELDS} for r in csv.DictReader(fh)]


def write(rows, path):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(sorted(rows, key=lambda r: r["date"]))


def docs_from(raw):
    """Store list output in any of its shapes: a list of {id, data} or plain dicts, or a dict wrapping the list."""
    if isinstance(raw, dict):
        raw = raw.get("docs") or raw.get("documents") or raw.get("items") or raw.get("rows") or []
    out = []
    for x in raw or []:
        if not isinstance(x, dict):
            continue
        d = dict(x.get("data")) if isinstance(x.get("data"), dict) else dict(x)
        d.setdefault("date", str(x.get("id") or x.get("doc_id") or "").split("/")[-1])
        out.append(d)
    return out


def _reps(v):
    try:
        n = int(float(v))
    except (TypeError, ValueError):
        return ""
    return str(n) if 0 <= n <= 500 else ""


def ingest(docs, path):
    """A document replaces its day's row only when its saved_at is newer."""
    rows = {r["date"]: r for r in read(path)}
    changed = 0
    for d in docs:
        try:
            day = date.fromisoformat(str(d.get("date"))[:10]).isoformat()
        except ValueError:
            continue
        saved = str(d.get("saved_at") or "")
        if day in rows and rows[day]["saved_at"] >= saved:
            continue
        done = [str(x) for x in (d.get("done") or []) if str(x).replace("_", "").replace("@", "").isalnum()]
        test = d.get("test") if isinstance(d.get("test"), dict) else {}
        rows[day] = {"date": day, "done": ";".join(sorted(set(done))), "saved_at": saved,
                     **{"test_" + t: _reps(test.get(t)) for t in TEST_IDS}}
        changed += 1
    if changed:
        write(list(rows.values()), path)
    return changed


def off_days(week_rows, cfg):
    types = set(cfg.get("off_types") or ["strength"])
    return {r["date"] for r in week_rows if r.get("kind") == "day" and r.get("type") in types and r.get("date")}


def last_tests(log, before):
    """{test id: (date, reps)} from the newest row before `before` that has that test."""
    out = {}
    for r in sorted(log, key=lambda r: r["date"]):
        if r["date"] >= before.isoformat():
            break
        for t in TEST_IDS:
            if r.get("test_" + t):
                out[t] = (r["date"], int(r["test_" + t]))
    return out


def target(move, tests, rnd=None):
    """A test move: pct of the last test, never closer than rir reps to it, at least 1 (the round's pct and rir when it has
    them); a fixed move: its reps plus the round's `add`."""
    rnd = rnd or {}
    if move.get("test"):
        best = (tests.get(move["test"]) or (None, None))[1]
        if not best:
            return None
        rir = int(rnd.get("rir", move.get("rir", 3)))
        return max(1, min(round(best * float(rnd.get("pct", move.get("pct", 0.6)))), best - rir))
    return int(move["reps"]) + int(rnd.get("add", 0)) if move.get("reps") else None


def day(d, cfg, log, offs):
    """The card for date d: {date, mode: test | check | off | none, n, items: [...]}."""
    start = date.fromisoformat(cfg["start"])
    n = (d - start).days + 1
    total = int(cfg.get("days", 90))
    if n < 1 or n > total:
        return {"date": d.isoformat(), "mode": "none", "n": n, "items": []}
    if d.isoformat() in offs:
        return {"date": d.isoformat(), "mode": "off", "n": n, "items": []}
    tests = last_tests(log, d)
    every = int(cfg.get("test_every_days", 7))
    newest = max((dt for dt, _ in tests.values()), default=None)
    own = next((r for r in log if r["date"] == d.isoformat()), None)
    tested_today = bool(own and any(own.get("test_" + t) for t in TEST_IDS))
    due = tested_today or newest is None or (d - date.fromisoformat(newest)).days >= every
    items = []
    rounds = cfg.get("rounds") or []
    if due:
        for t in cfg.get("tests") or []:
            # the daily move this test sets, so the card can show the new targets the moment the test is typed
            uses = next((a for m in cfg.get("moves") or [] for a in (m.get("alt") or [m]) if a.get("test") == t["id"]), {})
            aims = [{"round": r["name"], "pct": r.get("pct", uses.get("pct", 0.6)), "rir": r.get("rir", uses.get("rir", 3))}
                    for r in rounds] or [{"round": "", "pct": uses.get("pct", ""), "rir": uses.get("rir", "")}]
            items.append({"id": "test_" + t["id"], "name": t["name"], "kind": "test", "how": t.get("how", ""),
                          "last": (tests.get(t["id"]) or ("", ""))[1], "sets": uses.get("name", ""), "aims": aims})
    # a test day is one round with plain ids; other days take every round, ids "<move>@<round>"
    for rnd in ([None] if due or not rounds else rounds):
        for m in cfg.get("moves") or []:
            if due and any(a.get("test") for a in m.get("alt") or [m]):
                continue  # the test is that move's set today (a pull test covers the pull, whichever turn it is)
            if m.get("alt"):
                m = m["alt"][(n - 1) % len(m["alt"])]
            reps = target(m, tests, rnd)
            if reps is None:
                continue
            it = {"id": m["id"] + ("@" + rnd["id"] if rnd else ""), "name": m["name"], "kind": "check", "reps": reps,
                  "lb": m.get("lb", ""), "how": m.get("how", "")}
            if rnd:
                it.update(round=rnd["id"], round_name=rnd["name"], round_how=rnd.get("how", ""))
            items.append(it)
    return {"date": d.isoformat(), "mode": "test" if due else "check", "n": n, "items": items}


def complete(r, card):
    """How many rounds the day kept: a test day keeps 1 when every test is typed and every tick done; another day keeps
    each round whose ticks are all done (one round keeps the day, the athlete, Dec 15, 2026: "ill do my best to do both but a
    promis to do one")."""
    if not r or card["mode"] not in ("test", "check"):
        return 0
    done = set(filter(None, r["done"].split(";")))
    if card["mode"] == "test":
        ok = all(r.get(it["id"]) if it["kind"] == "test" else it["id"] in done for it in card["items"])
        return int(ok)
    by = {}
    for it in card["items"]:
        by.setdefault(it.get("round", ""), []).append(it["id"] in done)
    return sum(all(v) for v in by.values())


def progress(today, cfg, log, offs):
    start = date.fromisoformat(cfg["start"])
    by = {r["date"]: r for r in log}
    active = done = both = 0
    for i in range(max(0, min((today - start).days, int(cfg.get("days", 90))))):  # days before today
        d = start + timedelta(days=i)
        card = day(d, cfg, log, offs)
        if card["mode"] in ("test", "check"):
            active += 1
            k = complete(by.get(d.isoformat()), card)
            done += k >= 1
            both += k >= 2
    n = (today - start).days + 1
    pct = round(100 * done / active) if active else 100
    tier = ""
    for at, t in cfg.get("tiers") or []:
        if n - 1 >= int(at) and pct >= int(cfg.get("keep_pct", 80)):
            tier = t
    return {"active": active, "done": done, "both": both, "pct": pct, "tier": tier}


def rows(today, week_rows, root=ROOT, cfg=None):
    """coach.json rows: one micro_day for today and tomorrow (the page opens past midnight before the next build), and
    one micro_meta. Nothing when the profile has no challenge or it is over."""
    cfg = cfg if cfg is not None else config(root)
    if not cfg:
        return []
    start = date.fromisoformat(cfg["start"])
    end = start + timedelta(days=int(cfg.get("days", 90)) - 1)
    if today > end:
        return []
    log = read(os.path.join(root, PATH))
    offs = off_days(week_rows, cfg)
    out = []
    for d in (today, today + timedelta(days=1)):
        c = day(d, cfg, log, offs)
        if c["mode"] != "none":
            out.append({"kind": "micro_day", "date": c["date"], "mode": c["mode"], "n": c["n"], "items": json.dumps(c["items"])})
    p = progress(today, cfg, log, offs)
    tests = last_tests(log, today + timedelta(days=1))
    out.append({"kind": "micro_meta", "name": cfg.get("name") or "90 day challenge", "start": cfg["start"], "end": end.isoformat(), "days": int(cfg.get("days", 90)),
                "active": p["active"], "done": p["done"], "both": p["both"], "pct": p["pct"], "tier": p["tier"],
                "tiers": json.dumps(cfg.get("tiers") or []), "keep_pct": int(cfg.get("keep_pct", 80)),
                **{"test_" + t: (tests.get(t) or ("", ""))[1] for t in TEST_IDS},
                **{"test_" + t + "_on": (tests.get(t) or ("", ""))[0] for t in TEST_IDS}})
    return out


def main(argv):
    if len(argv) >= 2 and argv[0] == "ingest":
        with open(argv[1]) as fh:
            n = ingest(docs_from(json.load(fh)), os.path.join(ROOT, PATH))
        print(f"micro_log: {n} new or newer")
        return 0
    if argv and argv[0] == "today":
        d = date.fromisoformat(argv[1]) if len(argv) > 1 else date.today()
        with open(os.path.join(ROOT, "coach/week.json")) as fh:
            wk = json.load(fh).get("rows", [])
        for r in rows(d, wk):
            print(json.dumps(r))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
