"""A refusal is an observation. Never drop it or score an impossible change."""
from copy import deepcopy
from unittest import TestCase

import decisions as d


class DecisionAudit(TestCase):
    def setUp(self):
        self.rows = d.load(d.REPEATS)

    def test_branches(self):
        raw = d.audit_lab()
        live = d.audit_live(raw)
        self.assertEqual(live["edge"], [[[309, 460], 48], [[460, 386], 124]])
        self.assertEqual(sum(r["flipped"] for r in raw.values()), 2)
        self.assertEqual(sum(r["midpointDelta"] * r["endDelta"] < 0 for r in raw.values()), 6)

    def test_keep_both_seats_and_refusals(self):
        report = d.audit_repeat(self.rows)
        self.assertEqual(report["link"]["refused"], 16)
        self.assertEqual(report["link"]["changed"], 0)
        self.assertEqual(sum(c["pairs"] for c in report.values()), 48)
        for wrong in (self.rows[:-1], self.rows[:1]+self.rows[:-1]):
            with self.assertRaises(ValueError):
                d.audit_repeat(wrong)

    def test_detect_forged_response_and_outcome(self):
        for kind in ("earlier", "other", "duplicate", "pretend", "unfinished", "same_choice"):
            rows = deepcopy(self.rows)
            refused = rows[2]
            if kind == "earlier":
                refused["receipt"]["tick"] -= 100
            if kind == "other":
                refused["receipt"]["unit"] += 10
            if kind == "duplicate":
                rows[1]["seat"] = 0
            if kind == "pretend":
                refused["receipt"]["status"] = "accepted"
            if kind == "unfinished":
                refused["outcomes"][1]["winner"] = -1
            if kind == "same_choice":
                refused["outcomes"][1]["remaining"][0] += 1
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                d.audit_repeat(rows)

    def test_second_requests_require_a_new_player_order_and_the_actual_menu(self):
        menus, later = d.load(d.MENUS), d.load(d.LATER)
        c = d.audit_center(self.rows, menus, later)
        self.assertEqual((c["recent"], c["protect"], c["accepted"], c["unavailable"], c["expired"]),
                         (10, 6, 9, 5, 2))
        self.assertEqual((c["rescued"], c["cost"]), (1, 2))
        for kind in ("offer", "age", "double", "missing", "earlier", "wrong", "benefit", "switch"):
            menus, later = d.load(d.MENUS), d.load(d.LATER)
            accepted = later[2]
            first = next(r for r in menus[3]["reviews"] if r["t"] == 1120)
            if kind == "offer":
                first["aged"].remove("combine")
            if kind == "age":
                first["latest"][1]["age"] = 400
            if kind == "double":
                menus[3]["reviews"].append(first)
            if kind == "missing":
                accepted["orders"].pop()
            if kind == "earlier":
                accepted["orders"][-1]["tick"] = 1120
            if kind == "wrong":
                accepted["receipts"][-1]["slot"] += 1
            if kind == "benefit":
                next(r for r in later if r["stop"] == "expired")["remaining"][0] += 1
            if kind == "switch":
                later.reverse()
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                d.audit_center(self.rows, menus, later)
