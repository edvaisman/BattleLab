"""Adversarial checks on pairing, schedule, checkpoints and serialization."""

from copy import deepcopy
from pathlib import Path
from unittest import TestCase, main
from .design import SCHEDULE, TEAMS, SEEDS, config, dims, packed, fixture, export, timing, validate


def batch(conf):
    block = [fixture(conf, j) for j in range(48)]
    rows = [[v["id"], v["seed"], 100, 2, "time", v["sameOpening"]] for v in block]
    r = dict(decisions=5, mean_abs_return=1.0, max_logit_error=0.000001)
    return dict(
        step=1,
        before="1" * 64,
        after="2" * 64,
        matches=rows,
        opening=[["a" * 16, "b" * 16]] * 48,
        general=r.copy(),
        commander=r.copy(),
        choices={"commander/near": 5, "general/press": 5},
    )


class TestDesign(TestCase):
    def test_all_training_blocks_are_matched_but_independent(self):
        ids = set()
        for k in range(len(SEEDS)):
            fixtures = [fixture(config(k, "small"), i) for i in range(4800)]
            ids.update(v["seed"] for v in fixtures)
            for arm in TEAMS:
                self.assertEqual(
                    fixtures,
                    [dict(fixture(config(k, arm), i), feedback="decision") for i in range(4800)],
                )
            self.assertEqual(sum(v["auditTiming"] for v in fixtures), 48)
        self.assertEqual(len(ids), 24000)
        self.assertEqual(len(set(SEEDS)), len(SEEDS))
        self.assertNotIn(config(-1, "small")["first"], ids)

    def test_no_schedule_position_is_permanently_forced(self):
        for k in range(100):
            for j in range(8):
                starts = [fixture(config(1, "small"), k * 48 + j + 8 * m) for m in range(6)]
                self.assertEqual({r["id"] for r in starts}, {SCHEDULE[j]})
                self.assertEqual(sum(r["sameOpening"] for r in starts), 2)
        self.assertEqual(
            [sum((i + i // 8) % 3 == 0 for i in range(j, 48, 8)) for j in range(8)],
            [6, 0, 0, 6, 0, 0, 6, 0],
        )

    def test_actor_size_is_explicit(self):
        for team in TEAMS:
            c = config(0, team)
            self.assertEqual(sum(sum(dims(h).values()) for h in c["widths"].values()), c["params"])
        for k, t in [(5, "small"), (2, "wider"), (-2, "large")]:
            with self.assertRaises(ValueError):
                config(k, t)

    def test_export_matches_released_tool(self):
        from freeze import frozen

        path = Path("packages/simulation-core/src/v3/chain/weights.json")
        c = config(0, "small")
        self.assertEqual(export(path.read_bytes(), c), frozen(path))
        with self.assertRaises(ValueError):
            export(path.read_bytes(), config(0, "medium"))
        with self.assertRaises(ValueError):
            export(packed({"version": 2}), c)

    def test_wrong_schedule_or_decision_count_does_not_pass(self):
        c = config(0, "small")
        r = batch(c)
        self.assertEqual(validate(c, [r], 1), r["after"])
        for key, value in [
            ("step", 2),
            ("after", r["before"]),
            ("opening", []),
            ("matches", r["matches"][:38]),
            ("choices", {"commander/drive": 5, "general/press": 4}),
        ]:
            with self.assertRaises(ValueError):
                validate(c, [{**r, key: value}], 1)
        for j, x in enumerate(["secret", 9800000, 0, -1, "", False]):
            changed = deepcopy(r)
            changed["matches"][0][j] = x
            with self.assertRaises(ValueError):
                validate(c, [changed], 1)
        changed = deepcopy(r)
        changed["commander"]["max_logit_error"] = 0.01
        with self.assertRaises(ValueError):
            validate(c, [changed], 1)

    def test_control_uses_identical_initial_decisions(self):
        a = batch(config(0, "small"))
        b = batch(config(0, "interval"))
        with self.assertRaises(ValueError):
            timing(a, b)
        for role in ("general", "commander"):
            b[role]["mean_abs_return"] = 0.5
        b["after"] = "3" * 64
        timing(a, b)
        for k in ("before", "matches", "opening", "choices"):
            with self.assertRaises(ValueError):
                timing(a, {**b, k: None})


if __name__ == "__main__":
    main()
