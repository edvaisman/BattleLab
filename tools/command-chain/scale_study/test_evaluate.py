"""Shape and independence tests for native and common-General games."""

from copy import deepcopy
from unittest import TestCase, main
from field_credit import PIN
from .evaluate import ALL, RELEASE, CORE, check, jobs
from .score import difference, bootstrap
from .design import SEEDS


class Tests(TestCase):
    def test_equal_starts_and_budget(self):
        core = list(jobs(*RELEASE))[:720]

        def identities(s):
            return [(x["id"], x["rival"], x["seed"], x["seat"]) for x in s]

        self.assertEqual(len(set(identities(core))), 720)
        total = 0
        for p in ALL:
            rows = list(jobs(*p))
            total += len(rows)
            self.assertEqual(identities(rows[:720]), identities(core))
            common = [r for r in rows if r["commonGeneral"]]
            if p[1] in ("released", "interval"):
                self.assertEqual(len(common), 0)
            else:
                self.assertEqual(identities(common), identities(core))
            self.assertEqual(len([g for g in rows if 64000000 <= g["seed"] < 64002000]), 96)
            self.assertEqual(
                len([g for g in rows if g["seed"] >= 64002000]), 0 if p[1] == "interval" else 24
            )
        self.assertEqual(total, 28320)

    def test_reject_mislabeled_rewards(self):
        j = next(jobs(2, "medium"))
        pin = "2" * 64
        v = dict(
            **j,
            weights=pin,
            general=pin,
            field="original",
            duplicate=True,
            orders="1" * 16,
            reply="2" * 16,
            first="3" * 16,
            accepted=4,
            reviews=3,
            reserve=1,
            transfers=0,
            opponentOrders=3,
            votes=[3, 4],
            plans={"press": 3},
            byDuty={"press/drive": 4},
            tactics={"drive": 4},
            repeat=[2, 1],
            micros=[33, 77],
            base=dict(
                winner=0,
                score=1,
                utility=1,
                strength=0,
                control=0,
                ticks=630,
                reason="time",
                digest="d" * 16,
                losses=[4, 5],
            ),
        )
        check(j, v, pin)
        for bad in [
            dict(weights=PIN),
            dict(general=PIN),
            dict(commonGeneral=True),
            dict(duplicate=False),
            dict(votes=[2, 4]),
            dict(repeat=[2, 4]),
            dict(accepted=0),
            dict(byDuty={}),
            dict(base={**v["base"], "score": 0}),
            dict(field="profiles-v8"),
            dict(orders=""),
        ]:
            with self.assertRaises(ValueError):
                check(j, {**v, **bad}, pin)

    def test_same_observation_slot_cannot_be_replaced_across_maps_or_blocks(self):
        row = {**next(jobs(2, "medium")), "base": {"score": 1}, "orders": "a", "reply": "b"}
        second = deepcopy(row)
        second["base"]["score"] = 0.5
        second["reply"] = "c"
        r = difference([row], [second])
        self.assertEqual(
            (r["better"], r["delta"], r["ordersChanged"], r["replyChanged"]), (1, 0.5, 0, 1)
        )
        for key in ["id", "seed", "rival", "seat", "block"]:
            with self.assertRaises(ValueError):
                difference([row], [{**second, key: None}])

    def test_uncertainty_includes_shared_world_and_training_block_effects(self):
        def values(fn):
            return [[[fn(k, i) for i in range(60)] for _ in CORE] for k in range(len(SEEDS))]

        for fn in [lambda k, i: int(k < 2), lambda k, i: int(i < 30)]:
            interval = bootstrap(values(fn), 200)
            self.assertLess(interval[0], interval[1])
        self.assertEqual(bootstrap(values(lambda k, i: 0.25), 100), [0.25, 0.25])
        with self.assertRaises(ValueError):
            bootstrap(values(lambda k, i: 0)[1:])


if __name__ == "__main__":
    main()
