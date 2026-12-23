"""Run with python -B -m unittest discover -s tools/neon. Requires NumPy."""
import tempfile
import unittest
from pathlib import Path

import numpy as np

from model import StarGRUPolicy
from train import (ImmutableCheckpointStore, compute_loss_and_dlogits, load_sequences,
                   make_batches, run_grad_check, sha256_file, validate_rows)


def sample():
    # Three games, each with a General and a commander. The General's second
    # decision skips a review. The last legal action is beyond the old cap.
    n = 9
    groups, options = 4, 24
    side = np.zeros(n, dtype=np.int32)
    split = np.repeat(np.arange(3), 3)
    seq = np.repeat(np.arange(6), [2, 1] * 3)
    flag = (seq % 2 == 0)
    x = dict(game_id=split, world_family_id=split.copy(), split_id=split.copy(),
             seq_start=np.tile([1, 0, 1], 3), seq_id=seq, side=side, is_general=flag,
             map_id=side.copy(), teacher_id=side.copy(), action=np.tile([1, 21, 0], 3),
             seed=split + 100, slot_id=np.where(flag, -1, 3), tick=np.tile([20, 220, 120], 3),
             context=np.zeros((n, 32)), groups=np.zeros((n, groups, 40)),
             plans=np.zeros((n, options, 56)), group_mask=np.tile([1, 0, 1, 0], (n, 1)),
             legality_mask=np.tile([1, 1] + [0]*19 + [1, 0, 0], (n, 1)),
             n_groups=np.full(n, 2), n_plans=np.full(n, 3))
    return x


class DataChecks(unittest.TestCase):
    def test_input_and_memory_boundaries(self):
        d = sample()
        validate_rows(d)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "rows.npz"
            np.savez(path, **d, reward=np.arange(9), outcome=np.ones(9), memory=np.ones((9, 12)))
            splits, count, meta = load_sequences(path)
            self.assertEqual((count, meta["M"]), (22, 3))
            self.assertEqual([s["length"] for s in splits[0]], [2, 1])
            self.assertNotIn("reward", splits[0][0])
            self.assertNotIn("memory", splits[0][1])
            self.assertNotIn("outcome", splits[0][1])
            with self.assertRaisesRegex(ValueError, "Truncating legal"):
                load_sequences(path, 20)
            before = make_batches(splits[0])[0]
            self.assertEqual(before[-1].tolist(), [[2, -1], [0, 1]])
            self.assertEqual(before[5].tolist(), [[1, 0], [1, 1]])
            self.assertEqual(before[6][1, 1], 21)
            np.savez(path, **d, reward=np.zeros(9), outcome=np.zeros(9), memory=np.zeros((9, 12)))
            after = make_batches(load_sequences(path)[0][0])[0]
            for a, b in zip(before, after):
                np.testing.assert_array_equal(a, b)
            for name, expected in [("commander", 3), ("general", 6)]:
                roles, _, meta = load_sequences(path, role=name)
                self.assertEqual(meta["total_rows"], expected)
                self.assertTrue(all((s["slot_id"] < 0) == (name == "general")
                                    for v in roles.values() for s in v))
                self.assertEqual(roles[2][0]["ctx"][0, -1], int(name == "general"))

    def test_corruptions_fail_closed(self):
        for key, idx, value in [
            ("seed", 2, 101), ("world_family_id", 2, 2), ("game_id", 2, 1),
            ("tick", 1, 20), ("seq_start", 1, 1), ("seq_id", 5, 0),
            ("slot_id", 2, -2), ("side", 2, 2), ("is_general", 1, 0),
            ("slot_id", 1, 3), ("teacher_id", 1, 1), ("action", 1, 8),
            ("action", 1, 24), ("n_plans", 0, 2), ("n_groups", 1, 4),
            ("legality_mask", (0, 4), 2), ("group_mask", (0, 0), 0),
            ("context", (0, 1), np.inf), ("groups", (0, 1, 1), np.nan),
        ]:
            with self.subTest(key=key, value=value):
                d = sample()
                d[key][idx] = value
                with self.assertRaises(ValueError):
                    validate_rows(d)
        d = sample()
        d["action"] = d["action"].astype(bool)
        with self.assertRaises(ValueError):
            validate_rows(d)
        d = sample()
        d["seq_id"][1] = 999
        d["seq_start"][1] = 1
        with self.assertRaisesRegex(ValueError, "Repeated decision stream"):
            validate_rows(d)

    def test_gradients_mask_and_determinism(self):
        g = run_grad_check(samples_per_tensor=2)
        self.assertTrue(g["all_passed"])
        y = np.array([2])
        p = np.array([[1., 0., 1.]])
        for mode in ("logit", "prob"):
            options = dict(teacher_logits_list=[np.array([[1., 20., 0.]])], ens_mode=mode)
            a = compute_loss_and_dlogits(np.array([[0., 1e6, 2.]]), p, y, **options)
            b = compute_loss_and_dlogits(np.array([[0., -1e6, 2.]]), p, y, **options)
            self.assertEqual(a[0], b[0])
            np.testing.assert_array_equal(a[1], b[1])
            self.assertEqual(a[1][0, 1], 0)
            self.assertAlmostEqual(a[1].sum(), 0.)
        with self.assertRaises(ValueError):
            compute_loss_and_dlogits(p, p, np.array([1]))

    def test_no_checkpoint_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "run"
            store = ImmutableCheckpointStore(root, "test")
            metrics = dict(all=dict(nll=1., acc=.5, brier=.3, ece=.1))
            a = store.save_best(1, metrics, StarGRUPolicy(4, 8, seed=10))
            b = store.save_best(1, metrics, StarGRUPolicy(4, 8, seed=11))
            self.assertNotEqual(a["path"], b["path"])
            self.assertEqual(a["sha256"], sha256_file(a["path"]))
            self.assertNotEqual(a["sha256"], b["sha256"])
            with self.assertRaises(FileExistsError):
                ImmutableCheckpointStore(root, "test")
