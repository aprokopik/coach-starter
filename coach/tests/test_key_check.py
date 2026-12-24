"""Three key sessions every week (coach/engine/KEY-SESSIONS.md, coach/tools/key_check.py; the athlete, Nov 3, 2026)."""
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "coach", "tools"))
import key_check  # noqa: E402

BLOCK = {"kind": "block", "key": "b", "start": "2026-11-09", "end": "2026-11-22",
         **{f"pillar_{n}": f"p{n}" for n in (1, 2, 3)}, **{f"pillar_{n}_short": f"P{n}" for n in (1, 2, 3)}}
WEEK = [{"kind": "week", "week_start": "2026-11-09"}]


def day(date, key=False, pillar=None, why="because", typ="bike"):
    return {"kind": "day", "date": date, "title": "x", "type": typ, "key": key, "pillar": pillar, "why": why}


class TestKeyCheck(unittest.TestCase):
    def good(self):
        return WEEK + [day("2026-11-10", True, 1), day("2026-11-12", True, 2), day("2026-11-14", True, 3, typ="rest"), day("2026-11-11")]

    def test_three_with_a_rest_day_passes(self):
        self.assertEqual(key_check.problems([BLOCK], self.good()), [])

    def test_two_or_four_fail(self):
        rows = [r for r in self.good() if r.get("pillar") != 3]
        self.assertTrue(any("key session 3 appears 0" in x for x in key_check.problems([BLOCK], rows)))
        rows = self.good() + [day("2026-11-13", True, 1)]
        self.assertTrue(any("key session 1 appears 2" in x for x in key_check.problems([BLOCK], rows)))

    def test_key_pillar_why_rules(self):
        rows = self.good() + [day("2026-11-15", True, None), day("2026-11-15", False, 2), day("2026-11-16", True, 4)]
        rows[1]["why"] = ""
        p = key_check.problems([BLOCK], rows)
        for frag in ("key without a pillar", "without key true", "must be 1, 2 or 3", "needs a one-line why"):
            self.assertTrue(any(frag in x for x in p), frag)

    def test_weeks_before_the_rule_are_not_counted(self):
        old = [{"kind": "week", "week_start": "2026-10-26"}, day("2026-10-30", True, 1, why="")]
        self.assertEqual(key_check.problems([BLOCK], old), [])

    def test_a_lift_only_in_the_detail_is_flagged(self):
        # 6.36.0: Nov 13, 2026's lift lived only in a bike row's notes; from Nov 16 a lift gets its own row or its title
        hidden = dict(day("2026-11-18"), detail="Long Life Lifts 1 can follow later: upper body and core")
        named = dict(day("2026-11-19"), title="45 min easy ride + 15 min upper lift", detail="then the lift")
        own = dict(day("2026-11-20", typ="strength"), detail="Long Life Lifts upper half")
        before = dict(day("2026-11-13"), detail="Long Life Lifts 1 can follow later")
        p = [x for x in key_check.problems([BLOCK], [hidden, named, own, before]) if "lift" in x]
        self.assertEqual(len(p), 1)
        self.assertIn("2026-11-18", p[0])

    def test_block_needs_three_defaults(self):
        b = dict(BLOCK); del b["pillar_3_short"]
        self.assertTrue(any("pillar_3" in x for x in key_check.problems([b], self.good())))

    def test_frozen_plan_passes(self):
        # Real-shaped plan and week from the frozen copy; today's live files are checked in coach/tests/live/.
        here = os.path.dirname(os.path.abspath(__file__))
        fx = os.path.join(here, "fixtures", "repo", "coach")
        if not os.path.isdir(fx):
            self.skipTest("frozen athlete data is not shipped in the kit")
        self.assertEqual(key_check.problems(key_check._load(os.path.join(fx, "plan.json")), key_check._load(os.path.join(fx, "week.json"))), [])


class TitleLength(unittest.TestCase):
    """Clutter rule 10 (the athlete, Nov 29, 2026: "keep it shorter and not run off"): a session title or today's workout title over
    32 characters fails key_check, which the morning run must pass before publishing (32 fits the Today tile at 375 px)."""
    def test_long_titles_fail_and_short_ones_pass(self):
        self.assertTrue(key_check.today_title_problems({"date": "2026-11-30", "workout_title": "Long Life Lifts, upper body and core (legs off)"}))
        self.assertEqual(key_check.today_title_problems({"date": "2026-11-30", "workout_title": "Optional upper and core (hotel)"}), [])
        self.assertTrue(key_check.today_title_problems({"date": "2026-11-30", "workout_title": "Sweet spot 3x12 min (hotel Peloton)"}))



class TopUp(unittest.TestCase):
    """RULES 5 bounded top-up (6.186.0)."""
    LEGS = {"1a"}

    def rows(self, **extra):
        return [{"kind": "day", "date": "2026-11-30", "type": "bike", "title": "Sweet spot", "intensity": "hard", "key": True},
                dict({"kind": "day", "date": "2026-12-01", "type": "bike", "title": "Easy ride", "intensity": "easy",
                      "key": False, "topup_from": "2026-11-30"}, **extra),
                {"kind": "day", "date": "2026-12-04", "type": "bike", "title": "VO2", "intensity": "hard", "key": True}]

    def test_ok(self):
        self.assertEqual(key_check.topup_problems(self.rows(), self.LEGS), [])

    def test_hard_within_48h(self):
        rows = self.rows() + [{"kind": "day", "date": "2026-12-02", "type": "run", "title": "Tempo", "intensity": "hard"}]
        self.assertTrue(any("48 h" in p for p in key_check.topup_problems(rows, self.LEGS)))

    def test_legs_same_day(self):
        rows = self.rows() + [{"kind": "day", "date": "2026-12-01", "type": "strength", "title": "Full"}]
        self.assertTrue(any("leg" in p for p in key_check.topup_problems(rows, self.LEGS)))

    def test_no_short_key_and_window(self):
        probs = key_check.topup_problems(self.rows(topup_from="2026-11-25"), self.LEGS)
        self.assertTrue(any("no key session" in p for p in probs) and any("within 3 days" in p for p in probs))

    def test_once_a_week(self):
        rows = self.rows() + [{"kind": "day", "date": "2026-12-02", "type": "run", "title": "Easy run", "intensity": "easy",
                               "topup_from": "2026-11-30"}]
        self.assertTrue(any("2 top-ups" in p for p in key_check.topup_problems(rows, self.LEGS)))


class SwimFloor(unittest.TestCase):
    """Every swim is a full distance practice (the athlete, Dec 5, 2026: "If im swimming im never going to want to do just 30-35 min
    since i need to pay for pool access"): the Dec 6 swim was planned at 30 min with a 20 min Min."""
    FLOOR = {"yd": 2100, "minutes": 45}
    SWIM = {"kind": "day", "date": "2026-12-06", "type": "swim", "title": "Easy swim 2,100 yd", "minutes": 50,
            "fallback_minutes": 45, "upper_minutes": 60, "min_say": "2,100 yd easy", "plan_say": "400 easy · 3x300 steady: 2,100 yd",
            "max_say": "The plan, then 400 more easy: 2,500 yd"}

    def test_full_distance_passes(self):
        self.assertEqual(key_check.swim_problems([dict(self.SWIM)], self.FLOOR), [])

    def test_the_dec6_short_swim_fails(self):
        r = dict(self.SWIM, title="Easy swim 30 min (technique)", minutes=30, fallback_minutes=20, min_say="20 min easy",
                 plan_say="30 min easy", max_say="35 min easy")
        p = key_check.swim_problems([r], self.FLOOR)
        self.assertEqual(len(p), 2); self.assertIn("Min is 20", p[0]); self.assertIn("Plan is 30", p[1])

    def test_short_yards_fail(self):
        r = dict(self.SWIM, min_say="1,000 yd easy")
        self.assertIn("1,000 yd", key_check.swim_problems([r], self.FLOOR)[0])

    def test_either_or_swim_fails_but_race_passes(self):
        ride = {"kind": "day", "date": "2026-12-09", "type": "bike", "title": "Easy ride 40 min, or a swim", "minutes": 40}
        race = {"kind": "day", "date": "2027-06-13", "type": "race", "title": "a 70.3: swim, bike, run", "minutes": 400}
        p = key_check.swim_problems([ride, race], self.FLOOR)
        self.assertEqual(len(p), 1); self.assertIn("own row", p[0])

    def test_no_floor_or_older_rows_pass(self):
        r = dict(self.SWIM, minutes=30, fallback_minutes=20)
        self.assertEqual(key_check.swim_problems([r], {}), [])
        self.assertEqual(key_check.swim_problems([dict(r, date="2026-11-04")], self.FLOOR), [])

    def test_floor_has_one_home(self):
        self.assertEqual(key_check.swim_floor(os.path.join(os.path.dirname(__file__), "no-such-root")), {})

if __name__ == "__main__":
    unittest.main()


class TestLiftRows(unittest.TestCase):
    """Every week from Nov 23, 2026 holds its lift rows (the athlete, Nov 16, 2026: "you're not scheduling me for 2 lifts a week,
    but yet you're saying that is critical")."""
    WK = [{"kind": "week", "week_start": "2026-11-23"}]
    target = 2.0
    BLK = {**BLOCK, "start": "2026-11-23", "end": "2026-12-06"}

    def keys(self):
        return self.WK + [day("2026-11-24", True, 1), day("2026-11-26", True, 2), day("2026-11-29", True, 3)]

    def lifts(self, rows):
        return [x for x in key_check.problems([self.BLK], rows, self.target) if "lift row" in x]

    def test_a_week_with_no_lifts_fails(self):
        p = self.lifts(self.keys())
        self.assertEqual(len(p), 1)
        self.assertIn("0 lift rows, the target is 2 a week", p[0])

    def test_two_strength_rows_pass(self):
        rows = self.keys() + [day("2026-11-25", typ="strength"), day("2026-11-28", typ="strength")]
        self.assertEqual(self.lifts(rows), [])

    def test_a_lift_in_a_title_counts_but_an_either_or_does_not(self):
        both = dict(day("2026-11-28"), title="45 min easy ride + 15 min upper lift")
        either = dict(day("2026-11-28"), title="FTP test, then Long Life Lifts or an easy run")
        self.assertEqual(self.lifts(self.keys() + [day("2026-11-25", typ="strength"), both]), [])
        self.assertTrue(self.lifts(self.keys() + [day("2026-11-25", typ="strength"), either]))

    def test_an_exception_with_a_reason_is_exempt(self):
        rows = self.keys()
        rows[0] = {**rows[0], "lifts_exception": "taper week before the race: one light upper body session"}
        self.assertEqual(self.lifts(rows + [day("2026-11-25", typ="strength")]), [])

    def test_weeks_before_the_rule_and_no_target_pass(self):
        old = [{"kind": "week", "week_start": "2026-11-16"}, day("2026-11-18", True, 1), day("2026-11-21", True, 2), day("2026-11-22", True, 3)]
        self.assertEqual(self.lifts(old), [])
        self.target = 0
        self.assertEqual(self.lifts(self.keys()), [])

    def test_target_has_one_home(self):
        # the routine's per_week wins; the profile minimum is only the fallback (scratch files, never the live ones)
        import json, tempfile
        root = tempfile.mkdtemp()
        os.makedirs(os.path.join(root, "coach", "athlete"))
        json.dump({"strength_minimum_per_week": 1}, open(os.path.join(root, "coach", "athlete", "profile.json"), "w"))
        self.assertEqual(key_check.lift_target(root), 1.0)
        json.dump({"rows": [{"kind": "lift_routine", "per_week": 3}]}, open(os.path.join(root, "coach", "strength.json"), "w"))
        self.assertEqual(key_check.lift_target(root), 3.0)


class TestLiftRank(unittest.TestCase):
    """Lifts rank with the key sessions inside a lift_rank "key" period (the athlete, Nov 16, 2026); the brief's lift goal follows per_week."""
    WK = [{"kind": "week", "week_start": "2026-11-23", "lifts_exception": "busy work week"}]
    KEYS = [day("2026-11-24", True, 1), day("2026-11-26", True, 2), day("2026-11-29", True, 3)]
    FUEL = {"kind": "fuel", "key": "f1", "start": "2026-11-09", "end": "2026-12-20", "mode": "deficit", "lift_rank": "key"}

    def probs(self, plan, wk):
        return key_check.problems([BLOCK] + plan, wk + self.KEYS, 2.0)

    def test_busy_is_no_excuse_in_a_deficit(self):
        p = self.probs([self.FUEL], self.WK)
        self.assertTrue(any("lifts rank with the key sessions" in x for x in p), p)

    def test_illness_is(self):
        wk = [{**self.WK[0], "lifts_exception": "ill since Tuesday"}]
        self.assertFalse([x for x in self.probs([self.FUEL], wk) if "lift" in x])

    def test_outside_the_period_a_reason_is_enough(self):
        self.assertFalse([x for x in self.probs([{**self.FUEL, "start": "2027-02-01", "end": "2027-06-13", "mode": "maintenance", "lift_rank": None}], self.WK) if "lift" in x])

    def test_every_deficit_period_carries_the_rank(self):
        p = self.probs([{**self.FUEL, "lift_rank": None}], self.WK)
        self.assertTrue(any("needs lift_rank" in x for x in p))

    def test_brief_goal_follows_per_week(self):
        rows = [{"kind": "brief", "block_key": "b", "start": "2026-12-21", "end": "2027-02-14"},
                {"kind": "brief_kpi", "block_key": "b", "key": "lifts", "count_target": 12}]
        self.assertTrue(key_check.brief_problems(rows, 2.0))  # 8 weeks x 2 = 16
        rows[1]["count_target"] = 16
        self.assertEqual(key_check.brief_problems(rows, 2.0), [])
        old = [{"kind": "brief", "block_key": "a", "start": "2026-11-09", "end": "2026-12-20"}, {"kind": "brief_kpi", "block_key": "a", "key": "lifts", "count_target": 12}]
        self.assertEqual(key_check.brief_problems(old, 2.0), [])

class TestTitleNotes(unittest.TestCase):
    """Titles carry no scheduling notes from Nov 23, 2026 (the athlete, Nov 21: "this feels out of place")."""
    def test_flags_notes(self):
        for title in ("Long Life Lifts (any day that fits)", "Upper body lift (any time that day)", "Lift after the ride", "Lift, before or after the run"):
            rows = WEEK + [dict(day("2026-11-24", typ="strength"), title=title)]
            self.assertTrue(any("scheduling note" in x for x in key_check.problems([BLOCK], rows)), title)

    def test_plain_titles_and_older_weeks_pass(self):
        rows = WEEK + [dict(day("2026-11-24", typ="strength"), title="Long Life Lifts, upper body and core"),
                       dict(day("2026-11-21", typ="strength"), title="Lift (any day that fits)")]
        self.assertFalse([x for x in key_check.problems([BLOCK], rows) if "scheduling note" in x])


class TestLegsEveryWeek(unittest.TestCase):
    """RULES 4 legs near key sessions (the athlete, Nov 29, 2026, option A): legs move, never drop."""
    LEGS = {"W", "1a", "2a", "3a"}

    def lift(self, date, lifts=None):
        r = {"kind": "day", "date": date, "type": "strength", "title": "Long Life Lifts"}
        if lifts:
            r["lifts"] = lifts
        return r

    def test_upper_only_week_fails(self):
        rows = [{"kind": "week", "week_start": "2026-12-07"}, self.lift("2026-12-09", "1b;2b"), self.lift("2026-12-11", "1b;3b")]
        self.assertEqual(len(key_check.legs_problems(rows, self.LEGS)), 1)

    def test_full_routine_or_leg_slot_passes(self):
        for lifts in (None, "1a;1b"):
            rows = [{"kind": "week", "week_start": "2026-12-07"}, self.lift("2026-12-09", lifts)]
            self.assertEqual(key_check.legs_problems(rows, self.LEGS), [])

    def test_exception_needs_an_end_date(self):
        rows = [{"kind": "week", "week_start": "2026-12-07", "legs_exception": "knee pain"}, self.lift("2026-12-09", "1b")]
        self.assertIn("end date", key_check.legs_problems(rows, self.LEGS)[0])
        rows[0]["legs_exception"] = "knee pain until 2026-12-20"
        self.assertEqual(key_check.legs_problems(rows, self.LEGS), [])

    def test_weeks_before_the_rule_are_kept(self):
        rows = [{"kind": "week", "week_start": "2026-11-23"}, self.lift("2026-11-26", "1b")]
        self.assertEqual(key_check.legs_problems(rows, self.LEGS), [])


class SizeTexts(unittest.TestCase):
    """More info follows Min, Plan and Max (the athlete, Dec 1, 2026: "These still arent changing the more info data when toggling
    min/plan/max"): every session row of a written week carries each offered size's own text and a how line, with no planning
    notes; safe_push.py holds a week.json push that drops them."""
    RIDE = {"kind": "day", "date": "2026-12-01", "order": 1, "type": "bike", "title": "Peloton Power Zone Endurance 45",
            "minutes": 45, "fallback_minutes": 30, "upper_minutes": 60, "min_say": "30 min Low Impact class",
            "plan_say": "45 min Power Zone Endurance class", "max_say": "45 min Power Zone class", "how": "By heart rate, not watts"}

    def test_full_row_passes(self):
        self.assertEqual(key_check.size_text_problems([dict(self.RIDE)]), [])

    def test_missing_size_text_fails(self):
        r = dict(self.RIDE); del r["max_say"]
        p = key_check.size_text_problems([r])
        self.assertEqual(len(p), 1); self.assertIn("max_say (Max)", p[0])

    def test_zero_minute_size_needs_no_text(self):
        r = dict(self.RIDE, type="strength", fallback_minutes=0); del r["min_say"]
        self.assertEqual(key_check.size_text_problems([r]), [])

    def test_missing_how_fails(self):
        r = dict(self.RIDE); del r["how"]
        self.assertIn("how", key_check.size_text_problems([r])[0])

    def test_planning_note_fails(self):
        r = dict(self.RIDE, plan_say="Hotel Peloton class (the athlete, Nov 30: base hotel rides on Peloton)")
        self.assertTrue(any("planning note" in x for x in key_check.size_text_problems([r])))

    def test_rest_pencilled_and_older_rows_are_left(self):
        rest = {"kind": "day", "date": "2026-12-03", "type": "rest", "title": "Rest", "minutes": 0}
        old = dict(self.RIDE, date="2026-11-30"); del old["min_say"]
        pen = dict(self.RIDE, date="2026-12-08"); del pen["plan_say"]
        rows = [{"kind": "week", "week_start": "2026-12-07", "status": "pencilled"}, rest, old, pen]
        self.assertEqual(key_check.size_text_problems(rows), [])
        rows[0].pop("status")
        self.assertEqual(len(key_check.size_text_problems(rows)), 1)


class RealMax(unittest.TestCase):
    """A real Max (the athlete, Dec 14, 2026: "most land at same as plan"; picked C): easy, recovery, steady and long sessions carry a
    Max above Plan; hard, quality, test and race sessions may keep Max = Plan, which carries no max_say (the page greys it)."""
    EASY = {"kind": "day", "date": "2026-12-17", "type": "bike", "title": "Easy ride 45 min (Zwift)", "intensity": "easy",
            "minutes": 45, "upper_minutes": 55, "fallback_minutes": 30, "min_say": "30 min easy", "plan_say": "45 min easy",
            "max_say": "55 min easy", "how": "Ends on time"}
    HARD = {"kind": "day", "date": "2026-12-15", "type": "bike", "title": "Sweet spot 2x20 min (Zwift)", "intensity": "hard",
            "minutes": 70, "upper_minutes": 70, "fallback_minutes": 45, "min_say": "3x12", "plan_say": "2x20", "how": "Same watts"}

    def test_real_max_and_capped_hard_day_pass(self):
        self.assertEqual(key_check.max_problems([dict(self.EASY), dict(self.HARD)]), [])
        self.assertEqual(key_check.size_text_problems([dict(self.EASY), dict(self.HARD)]), [])

    def test_easy_day_with_max_equal_to_plan_fails(self):
        r = dict(self.EASY, upper_minutes=45); del r["max_say"]
        p = key_check.max_problems([r])
        self.assertEqual(len(p), 1); self.assertIn("real Max", p[0])
        self.assertEqual(key_check.max_problems([dict(r, max_exception="race week, nothing extra")]), [])

    def test_long_day_counts_too(self):
        r = dict(self.EASY, intensity="long", minutes=150, upper_minutes=150); del r["max_say"]
        self.assertEqual(len(key_check.max_problems([r])), 1)

    def test_copied_max_text_on_a_capped_day_fails(self):
        p = key_check.max_problems([dict(self.HARD, max_say="2x20")])
        self.assertEqual(len(p), 1); self.assertIn("drop max_say", p[0])

    def test_pencilled_and_older_rows_are_left(self):
        old = dict(self.EASY, date="2026-12-14", upper_minutes=45)
        pen = dict(self.EASY, date="2026-12-22", upper_minutes=45)
        rows = [{"kind": "week", "week_start": "2026-12-21", "status": "pencilled"}, old, pen]
        self.assertEqual(key_check.max_problems(rows), [])


class WideEasyMax(unittest.TestCase):
    """Wider easy day Max (the athlete, Dec 16, 2026: "for easy days i think having a bigger band for max if im feeling good has low
    down side"): easy, recovery and long Max 25 to 50% over Plan, capped only for a reason the profile names."""
    BAND = {"extra_pct": [25, 50], "cap_reasons": ["pain", "ill", "sick", "red", "test", "race", "time limit"]}
    RUN = {"kind": "day", "date": "2026-12-23", "type": "run", "title": "Easy run 30 min", "intensity": "easy",
           "minutes": 30, "upper_minutes": 45, "min_say": "20 min", "plan_say": "30 min easy", "max_say": "45 min easy"}

    def test_inside_band_passes_and_rounds_to_five(self):
        self.assertEqual(key_check.max_problems([dict(self.RUN)], self.BAND), [])
        self.assertEqual(key_check.max_problems([dict(self.RUN, upper_minutes=35)], self.BAND), [])  # 37.5 floors to 35
        self.assertEqual(key_check.max_problems([dict(self.RUN, minutes=45, upper_minutes=55)], self.BAND), [])

    def test_outside_band_fails(self):
        self.assertIn("outside the easy day band", key_check.max_problems([dict(self.RUN, upper_minutes=33)], self.BAND)[0])
        self.assertIn("outside the easy day band", key_check.max_problems([dict(self.RUN, upper_minutes=50)], self.BAND)[0])
        long = dict(self.RUN, intensity="long", minutes=150, upper_minutes=175)
        self.assertEqual(len(key_check.max_problems([long], self.BAND)), 1)

    def test_steady_and_hard_keep_the_plain_rule(self):
        self.assertEqual(key_check.max_problems([dict(self.RUN, intensity="steady", upper_minutes=33)], self.BAND), [])

    def test_cap_needs_an_allowed_reason(self):
        capped = dict(self.RUN, upper_minutes=30); del capped["max_say"]
        tired = dict(capped, max_exception="Tuesday ran 8 min past plan and a low night")
        self.assertIn("names no allowed reason", key_check.max_problems([tired], self.BAND)[0])
        for why in ("calf pain since Monday", "sick, sore throat", "Stressed, red readiness", "day before the 5K test",
                    "time limit: 30 min before work"):
            self.assertEqual(key_check.max_problems([dict(capped, max_exception=why)], self.BAND), [], why)
        self.assertNotEqual(key_check.max_problems([dict(capped, max_exception="will be tired")], self.BAND), [])

    def test_before_the_start_date_and_without_a_band_left(self):
        self.assertEqual(key_check.max_problems([dict(self.RUN, date="2026-12-16", upper_minutes=33)], self.BAND), [])
        self.assertEqual(key_check.max_problems([dict(self.RUN, upper_minutes=33)]), [])

    def test_band_is_read_from_a_profile(self):
        import tempfile
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, "coach/athlete"))
            with open(os.path.join(root, "coach/athlete/profile.json"), "w") as fh:
                json.dump({"easy_max": self.BAND}, fh)
            self.assertEqual(key_check.easy_max_band(root), self.BAND)
            self.assertEqual(key_check.easy_max_band(os.path.join(root, "nowhere")), {})


class TestLiftSpacing(unittest.TestCase):
    """Lift days apart (the athlete, Dec 14, 2026; RULES 4): back to back only for different body parts, never the week's only two."""
    LEGS = {"1a", "3a"}

    def lift(self, date, **kw):
        return {"kind": "day", "date": date, "title": "Lift", "type": "strength", **kw}

    def spacing(self, rows):
        return key_check.spacing_problems(rows, self.LEGS)

    def test_full_then_upper_fails(self):
        probs = self.spacing([self.lift("2026-12-16"), self.lift("2026-12-17", lifts="Wb;1b")])
        self.assertEqual(len(probs), 1)
        self.assertTrue(probs[0].startswith("2026-12-17") and "upper" in probs[0])

    def test_upper_then_legs_with_a_third_lift_passes(self):
        rows = [self.lift("2026-12-14", lifts="Wb;1b"), self.lift("2026-12-15", lifts="1a;3a"), self.lift("2026-12-18")]
        self.assertEqual(self.spacing(rows), [])

    def test_upper_then_legs_as_the_only_two_fails(self):
        probs = self.spacing([self.lift("2026-12-14", lifts="Wb;1b"), self.lift("2026-12-15", lifts="1a;3a")])
        self.assertEqual(len(probs), 1)
        self.assertIn("only two", probs[0])

    def test_a_day_apart_passes_across_weeks(self):
        rows = [self.lift("2026-12-14"), self.lift("2026-12-16"), self.lift("2026-12-21"), self.lift("2026-12-25")]
        self.assertEqual(self.spacing(rows), [])

    def test_sunday_then_monday_same_part_fails(self):
        self.assertEqual(len(self.spacing([self.lift("2026-12-20"), self.lift("2026-12-21")])), 1)

    def test_a_titled_lift_on_a_ride_row_counts_as_full(self):
        rows = [self.lift("2026-12-16", lifts="1a"), day("2026-12-17") | {"title": "Easy ride, then lift"}]
        self.assertEqual(len(self.spacing(rows)), 1)

    def test_exception_with_a_reason_passes(self):
        rows = [self.lift("2026-12-16"), self.lift("2026-12-17", spacing_exception="hotel gym only that day")]
        self.assertEqual(self.spacing(rows), [])

    def test_before_the_rule_is_not_counted(self):
        rows = [self.lift("2026-12-09"), self.lift("2026-12-10"), self.lift("2026-12-11")]
        self.assertEqual(self.spacing(rows), [])

    def test_saved_routine_reads_its_exercises(self):
        import json
        import tempfile
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, "coach"))
            with open(os.path.join(root, "coach/my_routines.json"), "w") as fh:
                json.dump({"rows": [{"id": "quick", "plan": [{"id": "face_x"}, {"id": "raise_x"}]},
                                    {"id": "legday", "plan": [{"id": "squat_x"}]}]}, fh)
            with open(os.path.join(root, "coach/exercises.json"), "w") as fh:
                json.dump({"rows": [{"id": "face_x", "legs": False}, {"id": "squat_x", "legs": True}]}, fh)
            self.assertEqual(key_check._routine_parts("quick", root), {"upper"})
            rows = [self.lift("2026-12-14", routine="quick"), self.lift("2026-12-15", routine="legday"), self.lift("2026-12-18")]
            self.assertEqual(key_check.spacing_problems(rows, self.LEGS, root), [])


class TestLiftDay(unittest.TestCase):
    """One day type per lift day (the athlete, Dec 23, 2026: "Fix" after the Dec 23 lift mixed Day A and Day B lifts)."""
    DAYS = {"heavy": {"W", "Wb", "1a", "3a", "4a"}, "moderate": {"Wc", "1c", "1d", "3b", "4a"}}

    def lift(self, date, **kw):
        return {"kind": "day", "date": date, "title": "Lift", "type": "strength", **kw}

    def test_dec23_mix_fails(self):
        probs = key_check.lift_day_problems([self.lift("2026-12-24", lift_day="heavy", lifts="Wb;1d;3a;3b;4a")], self.DAYS)
        self.assertEqual(len(probs), 1)
        self.assertIn("1d;3b not in the heavy day", probs[0])

    def test_one_day_type_passes(self):
        rows = [self.lift("2026-12-25", lift_day="moderate", lifts="Wc;1c;1d;3b", lifts_busy="Wc;1c"), self.lift("2026-12-30", lift_day="heavy")]
        self.assertEqual(key_check.lift_day_problems(rows, self.DAYS), [])

    def test_missing_lift_day_fails(self):
        self.assertIn("name lift_day", key_check.lift_day_problems([self.lift("2026-12-30")], self.DAYS)[0])

    def test_before_the_rule_and_own_routines_pass(self):
        rows = [self.lift("2026-12-23", lifts="Wb;1d"), self.lift("2026-12-30", routine="hotel")]
        self.assertEqual(key_check.lift_day_problems(rows, self.DAYS), [])
        self.assertEqual(key_check.lift_day_problems([self.lift("2026-12-30")], {}), [])
