import unittest
from copy import deepcopy
from unittest.mock import patch

from field_credit import PIN
from .collect import BOARDS, RIVALS, schedule, verify
from .predict import common, evaluate, inputs
from .score import comparison, contrast, menus, pairs, stats


def start(job):
    h = "a" * 16
    seen = job["seed"] % 1000 < 2
    row = dict(job, weights=PIN, stockControl=seen)
    if seen:
        row["stock"] = "b" * 16 if job["rival"] == "command-rules" else h
    base = dict(
        winner=1 - job["seat"],
        reason="control",
        ticks=420,
        score=0,
        control=0.0,
        strength=0.0,
        utility=0.0,
        digest=h,
        present=[39, 39],
        withdrawn=[0, 1],
        losses=[1, 0],
        orders=h,
        movement=h,
        earlyMotion=h,
        inside=0,
        margin=0,
    )
    changed = dict(base, winner=job["seat"], score=1, utility=1.0, digest="c" * 16)
    arms = [
        dict(base, name="near", work=[]),
        dict(changed, name="drive", work=[dict(j=1, partner=-1, x=2, z=0, task="wing")]),
    ]
    f = dict(context=[0.0] * 56, members=[[0.1] * 80], plans=[[[0.2] * 36], [[0.7] * 36]])
    d = dict(
        tick=20,
        slot=0,
        duty="protect",
        selected=0,
        rule=1,
        names=["near", "drive"],
        script=[0.0, 1.0],
        learned=[2.0, 1.0],
        members=[dict(id=1)],
        features=f,
        prefix=h,
        input=h,
        next=h,
        outside=h,
    )
    return dict(row, base=base, branches=arms, decision=d)


class Dispute(unittest.TestCase):
    def setUp(self):
        self.job = next(schedule())
        self.row = start(self.job)

    def test_balance(self):
        jobs = list(schedule())
        self.assertEqual((len(jobs), len({j["seed"] for j in jobs})), (1536, 768))
        self.assertEqual(sum(j["seed"] % 1000 < 2 for j in jobs), 24)
        for a, b in zip(jobs[::2], jobs[1::2], strict=True):
            self.assertEqual(dict(a, seat=1), b)
            self.assertEqual(a["seat"], 0)

    def test_negative_controls(self):
        verify(self.job, self.row)
        for path, bad in [
            (("decision", "selected"), 1),
            (("decision", "script"), [1.0, 0.0]),
            (("branches", 1, "work", 0, "partner"), 1),
            (("branches", 1, "work", 0, "j"), 7),
            (("branches", 0, "movement"), "x" * 16),
            (("branches", 1, "losses"), [1, 1]),
            (("branches", 1, "name"), "near"),
            (("stock",), "a" * 15 + "b"),
            (("decision", "features", "context", 1), 1.1),
        ]:
            with self.subTest(path=path):
                row = deepcopy(self.row)
                obj = row
                for k in path[:-1]:
                    obj = obj[k]
                obj[path[-1]] = bad
                with self.assertRaises(ValueError):
                    verify(self.job, row)

    def test_no_dispute(self):
        r = dict(self.row, branches=[])
        del r["decision"]
        verify(self.job, r)
        x = contrast(r, lambda _: self.fail("no menu"))
        self.assertEqual(stats([x])["same"], 1)
        self.assertEqual(menus([r])["disagreements"], 0)
        with self.assertRaises(ValueError):
            contrast(self.row, lambda _: -1)

    def test_join_uses_no_future_labels_or_rival(self):
        d = self.row["decision"]
        minimal = dict(decision=dict(features=d["features"], names=d["names"], selected=d["selected"]))
        blind = inputs([minimal])
        self.assertEqual(blind, inputs([self.row]))
        self.assertEqual(blind[0].labels, [[0.0] * 8] * 2)
        data = [dict(seed=s, decisions=[minimal["decision"]]) for s in (54_000_001, 54_000_390)]
        self.assertEqual(common(blind, data), {blind[0].signature: "fit"})
        with self.assertRaises(ValueError):
            evaluate([self.row], blind, {}, {})
        with patch("opening.predict.comparison", return_value={}):
            groups = evaluate([self.row], blind, {0: 1}, common(blind, data))["menus"][BOARDS[0]]
            self.assertEqual(groups["unseenDuringSelection"][RIVALS[0]]["n"], 0)
            self.assertEqual(groups["distinctOverlap"], dict(fit=1))

    def test_seed_paired_sign(self):
        rows = [start(j) for j in list(schedule())[:12]]
        choose = lambda r: int(r["id"] == BOARDS[0])
        result = comparison(rows, choose, 1)
        for group in result.values():
            self.assertEqual(group["interval95"], [1.0, 1.0])
            self.assertEqual(group["fields"][BOARDS[0]]["better"], 2)
            self.assertEqual(group["fields"][BOARDS[1]]["changedWork"], 0)
        with self.assertRaises(ValueError):
            pairs([contrast(rows[0], choose)] * 2, 1)


if __name__ == "__main__":
    unittest.main()
