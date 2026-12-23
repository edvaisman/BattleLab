"""Regression checks for separating game revisions from reward bookkeeping."""

from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from field_verify import get, unpack
from timing_eval import FRESH, jobs, SWAPS
from timing_history import ARCHIVE, prepare
from timing_history_eval import (
    ORIGINAL_LEDGER,
    PLAN,
    ROOT,
    compare_engines,
    engines,
    verify_ledger,
)


class HistoricalCredit(unittest.TestCase):
    def setUp(self):
        self.pilot = get(ROOT / "ordinary-first.json")
        self.old = get(ROOT / "boundaries.json")
        self.new = get(ROOT / "current-engine.json")

    def compare(self):
        return compare_engines(self.pilot, self.old, self.new)

    def test_matched_opening_and_game_revision_control(self):
        engines()
        self.assertEqual(self.compare(), get(ROOT / "engines.json"))
        self.assertEqual(
            self.compare()["counts"], dict(games=48, different=32, tick=32, result=3, reason=2)
        )
        self.assertEqual(self.old["total"]["decisions"], 2434)
        self.assertEqual(self.new["total"]["decisions"], 2299)
        self.assertEqual(
            self.old["total"]["generalShifted"] + self.old["total"]["commanderShifted"], 1573
        )

    def test_cannot_train_the_reference_on_current_rules(self):
        with self.assertRaisesRegex(ValueError, "replicate ordinary"):
            compare_engines(self.pilot, self.new, self.old)

    def test_missing_order_and_changed_reference_rejected(self):
        for name, mutate in [
            ("seed", lambda: self.new["games"][0]["outcome"].__setitem__(1, 4000001)),
            ("omitted", lambda: self.new["games"].pop()),
            ("actor", lambda: self.old["total"].__setitem__("commanderDecisions", 0)),
            ("orders", lambda: self.old["games"][3].__setitem__("orders", "missing")),
            ("ticks", lambda: self.old["games"][36]["outcome"].__setitem__(2, 1)),
            ("weight", lambda: self.old.__setitem__("raw", self.old["initial"])),
            ("turns", lambda: self.pilot["choices"].clear()),
            ("value", lambda: self.pilot["commander"].__setitem__("mse", 0)),
            ("shift", lambda: self.new["games"][0]["summary"].__setitem__("generalShifted", 500)),
            ("before", lambda: self.old["games"][1]["summary"].__setitem__("commanderStartLeak", -1)),
        ]:
            with self.subTest(name=name):
                self.setUp()
                mutate()
                with self.assertRaises(ValueError):
                    self.compare()

    def test_whole_ledger_except_elapsed_time(self):
        rows = unpack(ROOT, [ORIGINAL_LEDGER])[:100]
        rows[80]["seconds"] += 200
        verify_ledger(rows, 100)
        for key in ["choices", "matches", "general", "after"]:
            changed = deepcopy(rows)
            changed[82][key] = None
            with self.assertRaisesRegex(ValueError, "update 83 differs"):
                verify_ledger(changed, 100)
        with self.assertRaises(ValueError):
            verify_ledger(rows[:-1], 100)

    def test_disjoint_seeds_and_both_seats(self):
        used = set()
        for study, count in [(FRESH, 8400), (PLAN, 6560)]:
            total = 0
            for stage in ("primary", "transfer"):
                table = list(jobs(stage, study))
                self.assertEqual(len(table), 1440 if stage == "primary" else 400)
                for a, b in zip(table[::2], table[1::2], strict=True):
                    self.assertEqual(a["seat"], 0)
                    self.assertEqual(dict(a, seat=1), b)
                    self.assertNotIn(a["seed"], used)
                    used.add(a["seed"])
                arms = study.schedule[stage][3]
                self.assertEqual(len(set(arms)), len(arms))
                total += len(table) * len(arms)
            self.assertEqual(total, count)
        self.assertEqual(SWAPS["switchCommander"], ("interval", "decision"))
        self.assertEqual(SWAPS["switchGeneral"], ("decision", "interval"))

    def test_stage_in_separate_runtime_and_detect_changed_inputs(self):
        with TemporaryDirectory() as tmp:
            runtime = Path(tmp) / "run"
            engine = Path(tmp) / "engine"
            engine.mkdir()
            for folder in ("packages", "apps", "node_modules"):
                (engine / folder).mkdir()
            for name in ("package.json", "tsconfig.json"):
                (engine / name).write_text("{}")
            with patch("timing_history.subprocess.check_output", side_effect=["different"]):
                with self.assertRaisesRegex(ValueError, "clean"):
                    prepare(runtime, engine)
            with patch("timing_history.subprocess.check_output", side_effect=[ARCHIVE, "modified"]):
                with self.assertRaisesRegex(ValueError, "clean"):
                    prepare(runtime, engine)
            with patch("timing_history.subprocess.check_output", side_effect=[ARCHIVE, ""] * 3):
                root = prepare(runtime, engine)
                self.assertEqual(root, prepare(runtime, engine))
                self.assertEqual((root / "apps").resolve(), engine / "apps")
                self.assertFalse((engine / "tools").exists())
                (root / "tools" / "command-chain" / "rollout.ts").write_text("changed")
                with self.assertRaisesRegex(ValueError, "Changed worker"):
                    prepare(runtime, engine)


if __name__ == "__main__":
    unittest.main()
