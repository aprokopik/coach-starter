"""Live data checks: today's athlete files, as the coach and the data routes left them (6.2.2, Nov 10, 2026).

These are not unit tests. They read the live repo on purpose, so they live outside the unit suite
(`python3 -m unittest discover -s coach/tests` does not enter this folder) and never block a pull request.
CI runs them as their own step after the unit tests (tests.yml, "Live data checks"); a failure there means
a data file needs fixing, not the code. Run by hand from the repo root:

    python3 -m unittest discover -s coach/tests/live -v
"""
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "coach", "tools"))
os.chdir(ROOT)
import brief  # noqa: E402
import goal_check  # noqa: E402
import key_check  # noqa: E402
import lifts  # noqa: E402
import race_check  # noqa: E402
import markers  # noqa: E402


class LiveData(unittest.TestCase):
    def test_goal_copies_agree_with_home(self):
        # One home for dated goals (the athlete, Nov 12, 2026): no copy of the weight goal disagrees with profile.json
        self.assertEqual(goal_check.section(ROOT)["mismatches"], [])

    def test_no_block_holds_two_lifts_from_one_station(self):
        # the athlete, Dec 6, 2026: the pull-up bar is mounted in the squat rack (profile.json lift_stations)
        self.assertEqual(lifts.station_clashes(lifts.station_groups()), [])

    def test_no_lift_on_the_never_list(self):
        # the athlete, Dec 6, 2026: his right elbow does not extend fully, so no barbell deadlifts (profile.json lift_limits)
        self.assertEqual(lifts.limit_clashes(lifts.station_groups()), [])

    def test_every_pool_swim_reaches_the_swim_distances(self):
        # 6.216.2 (the athlete, Dec 6, 2026: "My swim distances are captured from the other swims"): each pool swim long enough for a
        # distance has a best at it, whatever unit the pool was set to; a gap means a swim the distance tiles silently dropped
        import csv
        acts = [a for a in csv.DictReader(open("data/activities.csv")) if "swim" in (a.get("type") or "").lower()]
        missing = []
        for _, sl, dist, lo, hi, _ in markers.SWIM_DIST:
            have = {d for d, _ in markers.swim_bests(acts, dist, lo, hi)[0]}
            for a in acts:
                p = f"data/activities/{a['activity_id']}.json"
                if not os.path.exists(p):
                    continue
                sm = json.load(open(p)).get("summary") or {}
                u = sm.get("unitOfPoolLength") or {}
                pool = (sm.get("poolLength") or 0) / (u.get("factor") or 100)
                if pool and (sm.get("activeLengths") or 0) * pool >= dist * 1.2 and a["local_start"][:10] not in have:
                    missing.append(f"{a['local_start'][:10]} {sl}")
        self.assertEqual(missing, [])

    def test_week_has_three_key_sessions(self):
        self.assertEqual(key_check.problems(key_check._load("coach/plan.json"), key_check._load("coach/week.json")), [])

    def test_shared_race_page_in_sync(self):
        rows = json.load(open(os.path.join(ROOT, "coach", "races.json")))["rows"]
        self.assertEqual(race_check.shared_page_status(rows), "in sync")

    def test_briefs_flat_and_complete(self):
        briefs, rows = brief.load()
        for r in rows:
            for k, v in r.items():
                self.assertNotIsInstance(v, (list, dict), f"{r.get('kind')}.{k} must be flat for the dashboard runtime")
        for b in briefs:
            ks = [r for r in rows if r.get("kind") == "brief_kpi" and r["block_key"] == b["block_key"]]
            self.assertTrue(1 <= len(ks) <= 3, "1 to 3 focus KPIs per brief")

    def test_lift_rotation_uses_the_library(self):
        lib = lifts.library()
        _, slots = lifts.routine_rows()
        for s in slots:
            self.assertIn(s["id"], lib, s["ex"])
        short = {b["key"]: b.get("short") for b in lifts.blocks()}
        for r in lifts.rot_doc()["rows"]:
            # at most 2 main slot swaps plus one finisher lift a block (RULES 4, the athlete, Dec 6, 2026, option A)
            fin = [s for s in r["swaps"] if lib[s["from"]]["pattern"] == "accessory"]
            self.assertLessEqual(len(r["swaps"]) - len(fin), 2, r["block_key"])
            self.assertLessEqual(len(fin), 1, r["block_key"])
            self.assertNotIn(short.get(r["block_key"]), ("Recover", "Taper"), r["block_key"])
            for s in r["swaps"]:
                self.assertEqual(lib[s["from"]]["pattern"], lib[s["to"]]["pattern"], (r["block_key"], s["ex"]))


class LiftDays(unittest.TestCase):
    """6.142.0: from Feb 1 every season step takes turns, heavy then moderate, on the four main lifts (the athlete, Nov 17, 2026)."""

    def test_phases_from_feb_carry_heavy_then_moderate(self):
        rows = json.load(open(os.path.join(ROOT, "coach", "strength.json")))["rows"]
        ph = [r for r in rows if r.get("kind") == "lift_phase" and r["start"] >= "2027-02-01"]
        self.assertTrue(ph)
        for p in ph:
            if p.get("mode") == "light":
                continue  # a Recover block: familiar lifts, same or lighter, no heavy day (RULES 4, Dec 6, 2026)
            self.assertEqual([(d["key"], d["lo"], d["hi"]) for d in p["days"]], [("heavy", 4, 6), ("moderate", 8, 12)], p["label"])
            self.assertEqual(p["days_ex"], ["Wb", "1a", "1c", "1d", "2c"])  # the deadlift keeps its own 8 (back, Nov 21)
            self.assertTrue(all(d.get("hint") for d in p["days"]))
            # 6.212.0 (the athlete, Dec 6, 2026, A "Two full body days"): Day A heavy and Day B moderate each list their own lifts
            self.assertIn("1a", p["days"][0]["ex"]); self.assertIn("1c", p["days"][1]["ex"])

    def test_taper_and_recover_blocks_have_lighter_lift_phases(self):
        """6.208.0 (the athlete, Dec 6, 2026, option A "Planned waves"): each Taper block keeps loads with 1 set on the main
        lifts, each Recover block from 2027 is mode light with 1 lift a week, and the dates match coach/plan.json."""
        rows = json.load(open(os.path.join(ROOT, "coach", "strength.json")))["rows"]
        ph = {(r["start"], r["end"]): r for r in rows if r.get("kind") == "lift_phase"}
        plan = json.load(open(os.path.join(ROOT, "coach", "plan.json")))
        blocks = [b for b in plan["rows"] if b.get("kind") == "block" and b["start"] >= "2027-01-01" and b.get("label", "").split(" ")[0] in ("Taper", "Recover")]
        self.assertTrue(blocks)
        for b in blocks:
            p = ph.get((b["start"], b["end"]))
            self.assertIsNotNone(p, b["key"])
            if b["label"].startswith("Taper"):
                self.assertEqual((p.get("sets"), p.get("sets_ex")), (1, ["Wb", "1a", "2a", "1c", "1d", "2c", "1b"]), b["key"])
            else:
                self.assertEqual((p.get("mode"), p.get("per_week")), ("light", 1), b["key"])


class OfferedMetricsHaveData(unittest.TestCase):
    """Every metric the Add a metric list offers as ready shows a figure (the athlete, Dec 7, 2026, picked All three after the
    Strength tile sat empty from Nov 1 to Dec 7: its lift log read failed behind a silent fallback, and the list still
    offered it as ready). Reads the committed coach.json, so the CI run after each build reports a tile the day it empties."""

    @classmethod
    def setUpClass(cls):
        import coach_json
        cls.rows = coach_json.load(os.path.join(ROOT, "coach", "dashboard", "coach.json"))["rows"]

    def test_build_caught_no_problems(self):
        b = next(r for r in self.rows if r.get("kind") == "build")
        self.assertFalse(b.get("problems"), b.get("problems"))

    def test_every_ready_metric_has_a_figure(self):
        rows = self.rows
        mk = {r["key"]: r for r in rows if r.get("kind") == "marker"}
        # the page draws a Fitness marker's tile only where a fit_kpi row places it; without one metrics.js draws the catalog
        # row, which has no figure of its own (Dec 7, 2026: key_lifts.STRENGTH_OFF dropped the Strength row, so the filled
        # marker still showed as a dash)
        placed = {r["key"] for r in rows if r.get("kind") == "fit_kpi"}
        pts = {}
        for r in rows:
            if r.get("kind") == "mpt" and r.get("value") not in (None, ""):
                pts[r["key"]] = pts.get(r["key"], 0) + 1
        empty = []
        for c in rows:
            if c.get("kind") != "cat_metric" or c.get("state") != "ready":
                continue
            k, m = c["key"], mk.get(c["key"])
            if m is not None and m.get("section") == "fitness" and k not in placed and c.get("shown"):
                if c.get("value") in (None, "") and not c.get("s1_value"):
                    empty.append(f"{k}: the marker has a figure but no fit_kpi row places its tile, so the page shows a dash")
            elif m is not None:
                if m.get("section") == "calc":  # the page calculates run and bike from the fitness rows
                    continue
                if str(m.get("value") or "").strip() in ("", "—"):
                    empty.append(f"{k}: marker has no value ({m.get('sub') or 'no sub'})")
                elif m.get("chart") and not pts.get(k):
                    empty.append(f"{k}: marker has a value but no chart points")
            elif c.get("value") in (None, "") and not c.get("s1_value") and not c.get("sub"):
                empty.append(f"{k}: no figure and no line saying what fills it")
        self.assertEqual(empty, [])


if __name__ == "__main__":
    unittest.main()
