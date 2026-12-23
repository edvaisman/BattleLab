import unittest
from copy import deepcopy

from score import bootstrap, check, jobs, totals


def fixture(j):
    pin = "bd3a" * 4
    final = dict(
        ticks=1720,
        winner=j["seat"],
        reason="control-target",
        remaining=[220, 170],
        digest=pin,
        margin=0.0,
    )
    arm = dict(
        chosen=0, changed=0, seat=j["seat"], orders=pin, final=final, points=[120, 120], losses=[0, 0]
    )
    row = dict(
        g=j,
        prefix=pin,
        baseline=arm,
        right=deepcopy(arm),
        sameRoster=True,
        changedWork=False,
        menu=[dict(id="continue", focus=-1, rank=1, p=0.7), dict(id="protect", focus=2, rank=2, p=0.3)],
        marginDeltaTicks=0,
        reply=None,
        transfer=None,
        motion=None,
        losses=None,
        control=None,
        enemySight=None,
    )
    if j["seed"] % 1000 == 0:
        row.update(check=dict(live=pin, twin=pin))
    return row


class ScoreTest(unittest.TestCase):
    def test_menu_modifications(self):
        j = next(jobs())
        r = fixture(j)
        check(r, j)
        for path, value in [
            (("menu", 1, "id"), "press"),
            (("right", "changed"), 1),
            (("check", "twin"), "?"),
            (("enemySight",), 1120),
            (("right", "final", "margin"), 20.0),
            (("transfer",), 920),
        ]:
            with self.subTest(path=path):
                row = deepcopy(r)
                obj = row
                for k in path[:-1]:
                    obj = obj[k]
                obj[path[-1]] = value
                with self.assertRaises(ValueError):
                    check(row, j)

    def test_seat_orientation(self):
        rows = [fixture(j) for j in list(jobs())[:2]]
        for r in rows:
            r["menu"][1]["id"] = "press"
            r.update(changedWork=True, reply=1120, enemySight=1020)
            r["right"].update(chosen=1, changed=1)
            r["right"]["losses"][r["g"]["seat"]] = 40
            check(r, r["g"])
        stats = totals(rows)
        self.assertEqual(stats["mean_casualty_change"], 40)
        self.assertEqual(stats["mean_opponent_casualty_change"], 0)
        self.assertEqual(stats["opponent_timing_in_40s"], dict(sightFirst=2))

    def test_discovery_and_negative_controls(self):
        from discovery import verify, key, load

        reported = {(r["seed"], key(r)): r for r in load("reported.json")}
        for legacy, tag in [(True, "original"), (False, "current")]:
            rows = load(tag + "-2.json")
            verify(2, legacy, rows, reported)
            for k in ("enemy", "sight"):
                broken = deepcopy(rows)
                broken[1]["opening"][k] = {}
                with self.assertRaises(ValueError):
                    verify(2, legacy, broken, reported)
            wrong = deepcopy(rows)
            wrong[1]["chosen"] = wrong[1]["greedy"]
            with self.assertRaises(ValueError):
                verify(2, legacy, wrong, reported)
            twin = deepcopy(rows)
            twin[2]["final"]["digest"] = "b" * 16
            with self.assertRaises(ValueError):
                verify(2, legacy, twin, reported)

    def test_seed_pairs(self):
        rows = [fixture(j) for j in jobs()]
        self.assertEqual(bootstrap(rows, 200), [0.0, 0.0])
        rows[:2] = rows[1::-1]
        with self.assertRaises(ValueError):
            bootstrap(rows, 200)


if __name__ == "__main__":
    unittest.main()
