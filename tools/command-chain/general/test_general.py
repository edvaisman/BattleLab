"""No test requires the held-out outcomes."""

from base64 import b64encode
from copy import deepcopy
import unittest

import numpy as np
import torch

from forecast.model import flat_bytes
from .score import metrics, baselines, forecasts
from .play import audit, contrasts
from .examples import batch, example, Episode, shuffle_outcomes
from .model import General, restore, objective, stable
from .parity import observation, verify_parity
from .source import STATE, ACTION, HISTORY, schedule, check, PIN, verify_pairs
from .train import RUNS, select, fit, verify, tuning


def fixture(n, k, m, seed=0):
    rng = np.random.default_rng(seed)
    votes = rng.integers(-127, 128, (n, HISTORY), dtype="i1")
    arms = rng.integers(-127, 128, (m, ACTION), dtype="i1")
    truth = rng.random((n, 8), dtype="f4")
    labels = rng.random((m, 8), dtype="f4")
    if k >= 0:
        arms[0] = votes[k, STATE:]
        labels[0] = truth[k]
    return Episode(votes, truth, k, arms, labels, 0 if k >= 0 else -1)


def receipt():
    job = next(schedule())
    b64 = lambda arr: b64encode(bytes(arr)).decode()
    sample = fixture(3, 1, 3)
    base = dict(
        score=0, winner=1, ticks=620, digest="e" * 16, control=0, strength=0, reason="alone", utility=0
    )
    calls = [[20 + i * 100, b64(v), 400, 2, 1, 180, 3, 1] for i, v in enumerate(sample.votes)]
    branches = [
        dict(first="b" * 16, ending=base.copy(), window=calls[1][2:], ours=None, rival=None)
        for _ in range(3)
    ]
    d = dict(
        prefix="a" * 16,
        observation="c" * 16,
        normal=0,
        branches=branches,
        labels=["continue/-1", "press/0", "protect/0"],
        menu=b64(sample.legal),
        tick=120,
    )
    row = dict(
        **job,
        army=[40, 40],
        logs=["a" * 16, "b" * 16],
        decision=d,
        history=calls,
        weights=PIN,
        base=base,
    )
    return job, row


class GeneralTest(unittest.TestCase):
    def setUp(self):
        stable()
        self.data = [fixture(5, 3, 5), fixture(12, 5, 2, 7), fixture(6, 2, 8, 4), fixture(6, 1, 3, 1)]

    def test_trajectory_matches_single_step(self):
        net = General(64)
        x, y = batch(self.data, training=True)
        with torch.inference_mode():
            touched = 0
            for e in self.data:
                h = None
                for i, vote in enumerate(e.votes):
                    act = e.votes[i - 1, STATE:] if i else np.zeros(ACTION, dtype="i1")
                    raw = torch.from_numpy(np.concatenate([vote[:STATE], act])).float() / 127
                    inp = net.observation(raw).tanh().reshape(1, 1, -1)
                    _, h = net.gru(inp, h)
                    if i == e.turn:
                        prediction = net.forecast(
                            h[0].expand(len(e.legal), -1), torch.from_numpy(e.legal).float() / 127
                        )
                        torch.testing.assert_close(net(x)[y.menu[touched, y.valid[touched]]], prediction)
                        touched += 1
        self.assertEqual(touched, len(self.data))

    def test_future_and_normal_choice_independence(self):
        net = General(64)
        t = self.data[0].turn
        altered = deepcopy(self.data)
        altered[0].votes[t + 1 :] = 127
        altered[0].votes[t, STATE:] = -85
        altered[0].labels[:] = 1
        altered[0].factual[:] = 0
        for m in ("full", "reset", "reverse"):
            self.assertEqual(observation(self.data[0], m), observation(altered[0], m))
            for a, b in zip(batch(self.data, mode=m)[0], batch(altered, mode=m)[0], strict=True):
                self.assertTrue(torch.equal(a, b))
        a, y = batch(self.data, training=True)
        b, z = batch(altered, training=True)
        self.assertTrue(torch.equal(net(a)[y.actual :], net(b)[z.actual :]))
        self.assertFalse(torch.equal(net(a), net(b)))

    def test_earlier_inputs_matter_only_with_memory(self):
        net = General(64)
        altered = deepcopy(self.data)
        altered[0].votes[: altered[0].turn] = 0
        for m in ("full", "reset", "reverse"):
            a = net(batch(self.data, mode=m)[0])
            b = net(batch(altered, mode=m)[0])
            self.assertEqual(torch.equal(a, b), m == "reset")
            self.assertTrue(torch.equal(a[5:], b[5:]))

    def test_menu_permutation_and_interleaving(self):
        net = General(64)
        examples = deepcopy(self.data)
        p = [4, 2, 1, 0, 3]
        a = examples[0]
        examples[0] = a._replace(legal=a.legal[p], labels=a.labels[p], normal=3)
        x, y = batch(self.data, training=True)
        q, z = batch(examples, training=True)
        self.assertTrue(torch.equal(net(x)[y.menu[0, :5]][p], net(q)[z.menu[0, :5]]))
        torch.testing.assert_close(objective(net(x), y), objective(net(q), z))
        p = shuffle_outcomes(self.data, 3)
        self.assertFalse(np.array_equal(p[0].labels, self.data[0].labels))
        for a, b in zip(p, self.data, strict=True):
            self.assertEqual(sorted(map(bytes, a.labels)), sorted(map(bytes, b.labels)))
            self.assertTrue(np.array_equal(a.votes, b.votes))

    def test_short_game_with_only_factual_targets(self):
        short = [fixture(1, -1, 0), fixture(3, -1, 0)]
        x, y = batch(short, training=True)
        self.assertEqual(y.actual, 4)
        self.assertEqual(y.valid.numel(), 0)
        loss = objective(General(64)(x), y)
        loss.backward()
        self.assertTrue(torch.isfinite(loss))

    def test_checkpoint(self):
        raw = flat_bytes(General(64))
        self.assertEqual(len(raw), 57416 * 4)
        with self.assertRaises(ValueError):
            restore(64, raw[:-4])
        with self.assertRaises(ValueError):
            restore(64, b"\xff" * 4 + raw[4:])
        test = verify_parity(raw, 64, self.data)
        self.assertEqual((test["decisions"], test["choiceDifferences"]), (12, 0))

    def test_controls_cannot_be_selected(self):
        trials = [
            dict(name=k, width=w, chosen=dict(epoch=1, regret=0.3 if k.startswith("w") else 0))
            for k, w in RUNS.items()
        ]
        self.assertEqual(select(trials[::-1])["width"], 64)
        trials[2]["chosen"]["regret"] = 0.299
        self.assertEqual(select(trials)["width"], 576)
        with self.assertRaises(ValueError):
            select(trials[:-1])

    def test_fit_and_mutation(self):
        report, raw = fit("w64", self.data, tuning(self.data), epochs=2)
        verify(report, raw, 2)
        with self.assertRaises(ValueError):
            verify(report, raw[:-1], 2)
        report["chosen"] = {"regret": -1}
        with self.assertRaises(ValueError):
            verify(report, raw, 2)

    def test_measured_regret_and_pair_differences(self):
        for e in self.data:
            e.labels[:, 0] = np.linspace(0, 1, num=len(e.legal))
        truth = [e.labels.tolist() for e in self.data]
        stats, choices = metrics(self.data, truth)
        self.assertEqual(
            (stats["pairRmse"], stats["regret"], stats["bestCount"]), (0, 0, len(self.data))
        )
        self.assertEqual(choices, [len(e.legal) - 1 for e in self.data])
        control = baselines(self.data)
        self.assertEqual(control["differentScore"], len(self.data))
        self.assertGreater(control["first"]["pairRmse"], 0)
        estimates = forecasts(General(64), self.data, "full")
        self.assertEqual(len(estimates), len(self.data))
        estimates[-1][1][2] = float("nan")
        with self.assertRaises(ValueError):
            metrics(self.data, estimates)

    def test_delay_and_gain_threshold(self):
        p = dict(repeatDelay=600, repeatGain=0.025)
        log = [[20], [120, 2, 0, 1, 0.025, 1], [620], [720, 2, 0, 1, 0.024, 0]]
        d = dict(tick=120, turn=2, advice=[dict(value=0), dict(value=0.025)], normal=0, issued=1)
        r = dict(audit=log, ending=dict(ticks=800), calls=2, changes=1, turns=4, decisions=[d])
        audit(r, p)
        r["audit"][2] = [620, 2, 0, 1, 0.024, 0]
        with self.assertRaises(ValueError):
            audit(r, p)
        r["audit"][2] = [620]
        r["audit"][3][-1] = 1
        with self.assertRaises(ValueError):
            audit(r, p)

    def test_seat_pair_resampling(self):
        rows = [
            dict(
                **job,
                full=dict(ending=dict(score=job["seat"])),
                released=dict(ending=dict(score=1 - job["seat"])),
            )
            for job in schedule("primary")
        ]
        self.assertEqual(contrasts(rows), dict(delta=0, ci95=[0, 0]))
        with self.assertRaises(ValueError):
            contrasts(rows[1:])

    def test_schedule(self):
        sets = []
        for stage, n in [("collection", 12288), ("primary", 1536), ("transfer", 168)]:
            games = list(schedule(stage))
            pairs = {j["seed"] for j in games}
            self.assertEqual(2 * len(pairs), n)
            self.assertTrue(
                all(
                    i["seed"] == j["seed"]
                    and [i["seat"], j["seat"]] == [0, 1]
                    and i["ordinal"] == j["ordinal"]
                    for i, j in zip(games[::2], games[1::2], strict=True)
                )
            )
            self.assertTrue(all(not (old & pairs) for old in sets))
            sets.append(pairs)

    def test_source_off_by_one_and_receipts(self):
        job, row = receipt()
        check(job, row, PIN)
        self.assertEqual(example(row).turn, 1)
        d = row["decision"]
        for obj, k, v in [
            (d, "tick", 20),
            (d, "normal", 1),
            (d["branches"][0], "rival", 120),
            (d["branches"][1], "ours", 120),
            (d["branches"][1], "window", [401, 2, 0, 0, 0, 0]),
            (row, "weights", "other"),
            (d["branches"][2], "rival", 222),
        ]:
            before = obj[k]
            obj[k] = v
            with self.assertRaises(ValueError):
                check(job, row, PIN)
            obj[k] = before
        a = {**row, "rival": "neural-v2"}
        b = {**a, "seat": 1, "base": {**a["base"], "score": 1}}
        verify_pairs([a, b])
        b["base"]["digest"] = "3" * 16
        with self.assertRaises(ValueError):
            verify_pairs([a, b])


if __name__ == "__main__":
    unittest.main()
