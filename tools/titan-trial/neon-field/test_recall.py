"""Protect the memory intervention against changed baselines, outcomes and inputs."""

from copy import deepcopy
import json
import unittest

from evidence import check_all
from games import ROOT
from recall import need, report, schedule, verify_row


class MemoryOrderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source, cls.refs = check_all()
        cls.jobs = list(schedule(cls.source))
        cls.rows = [json.loads(line) for line in (ROOT / "recall.jsonl").read_text().splitlines()]

    def check(self, i, row):
        j = self.jobs[i]
        p = j["index"]
        verify_row(row, j, self.source[p], self.refs[p])

    def reject(self, index, changes):
        for i, transform in enumerate(changes):
            with self.subTest(index=index, mutation=i):
                copy = deepcopy(self.rows[index])
                transform(copy)
                with self.assertRaises(ValueError):
                    self.check(index, copy)

    def test_exact_reviews(self):
        self.assertEqual(len(self.jobs), 60)
        self.assertEqual([j["arm"] for j in self.jobs], ["yes", "no"] * 30)
        for i, row in enumerate(self.rows):
            self.check(i, row)
        self.assertEqual(len(self.rows), len(self.jobs))
        out = report(self.rows)
        self.assertEqual((out["controls"], out["noOption"], out["sensitive"]["votes"]), (2, 8, 15))
        self.assertEqual(out["all"]["count"], 15)
        self.assertEqual(out["newCommanders"]["count"], 13)
        self.assertEqual(out, json.loads((ROOT / "recall.json").read_text()))

    def test_vote(self):
        self.check(0, self.rows[0])
        self.reject(
            0,
            [
                lambda r: r["votes"].pop(),
                lambda r: r["votes"][0].update(input="q" * 16),
                lambda r: r["votes"][0].update(next=""),
                lambda r: r["votes"][0]["times"].append(r["job"]["tick"]),
                lambda r: r["votes"][0]["times"].reverse(),
                lambda r: r["votes"][0]["picks"].pop(),
                lambda r: r["votes"][0].update(need=100),
                lambda r: r["votes"][0].update(reverse=-1),
                lambda r: r["votes"][0]["choices"].pop(),
                lambda r: r["votes"][0]["choices"][r["votes"][0]["normal"]].update(focus=27),
                lambda r: r["votes"][0]["picks"].__setitem__(0, True),
            ],
        )

    def test_results(self):
        self.reject(
            0,
            [
                lambda r: r["stock"].update(winner=0, score=1, control=[2400, 0]),
                lambda r: r["stock"]["receipt"].update(length=300),
                lambda r: r.pop("altered"),
                lambda r: r["altered"].update(digest="bad"),
                lambda r: r["altered"]["life"]["other"].update(routing=5700),
                lambda r: r["altered"]["life"]["own"].update(casualties=-1),
                lambda r: r["altered"].update(score=-1),
                lambda r: r["altered"].update(control=[2401, 0]),
                lambda r: r["altered"].update(reason="control-time", control=[2400, 0]),
                lambda r: r["altered"].update(work=[{"unit": -1}]),
                lambda r: r["altered"]["receipt"].update(body=r["stock"]["receipt"]["body"]),
            ],
        )

    def test_whole_point_score(self):
        # The two fractional clocks in this game both display 51 points.
        self.check(35, self.rows[35])
        row = self.rows[35]["stock"]
        self.assertEqual([x // 20 for x in row["control"]], [51, 51])
        self.assertEqual((row["winner"], row["score"], row["reason"]), (2, 0.5, "level-time"))

    def test_clock_and_repeat(self):
        self.reject(
            0,
            [
                lambda r: r["diff"].pop("points"),
                lambda r: r["diff"].update(move=10),
                lambda r: r["diff"].update(move=r["job"]["tick"] + 1),
                lambda r: r["diff"].update(reply=r["job"]["tick"]),
                lambda r: r["diff"].update(own=r["job"]["tick"] + 100),
                lambda r: r["diff"].update(troops=9500),
            ],
        )
        self.assertTrue(self.jobs[1]["negative"])
        self.check(1, self.rows[1])
        self.reject(
            1,
            [
                lambda r: r["diff"].update(own=r["job"]["tick"]),
                lambda r: r["altered"].update(digest="0" * 16),
            ],
        )

    def test_nonmonotonic_suffix(self):
        # A correct choice with one prior decision does not guarantee two also work.
        self.assertEqual(
            need([dict(need=3, picks=[0, 1, 0, 1, 1], normal=1, reverse=0)]),
            dict(votes=1, stableSuffix={"3": 1}, emptyChanges=1, reverseChanges=1, nonmonotonic=1),
        )


if __name__ == "__main__":
    unittest.main()
