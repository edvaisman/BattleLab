"""Mutation checks for reporting, accepting and carrying out one response."""

from copy import deepcopy
import unittest

from review import RULE, start, summary, validate, value


def example(i=0):
    setup = start(i)
    u = setup["side"] * 10
    ended = dict(
        winner=setup["side"],
        own=2400,
        other=1500,
        tick=6000,
        reason="control-target",
        losses=200,
        otherLosses=550,
        withdrawn=20,
        otherWithdrawn=220,
    )
    ordinary = dict(digest="1" * 64, ending=ended)
    note = dict(
        tick=1020, signal=dict(source=u, sector=0, observed=980, received=1000, cause="pressure")
    )
    rule = dict(start=920, expires=2120, rule=RULE, reviews=1, blocked=1, first=note)
    waiting = dict(
        **ordinary,
        record=rule,
        assigned=[],
        without=[],
        effect=dict(until=6000),
        changed=[],
        travel=[],
        omitted=[],
        replacements=[],
    )
    event = dict(
        **note,
        original=dict(id="protect", focus=2),
        changed=True,
        transfers=[],
        local=dict(choice="press", options=["press", "protect"]),
    )
    new_rule = dict(rule, order=event, rule=dict(**RULE, fallback="local"), blocked=0)
    duty = dict(unit=u, slot=0, task="wing", method="sweep", partner=-1, x=0, z=1)
    travel = dict(name="Cavalry", unit=u, firstAt=1030, samples=40, max=5, through=1420)
    local = dict(
        waiting,
        digest="3" * 64,
        record=new_rule,
        assigned=[duty],
        changed=[u],
        replacements=[u],
        travel=[travel],
        effect=dict(until=6000, own=1020, motion=1025, rival=1120, counter=1220),
    )
    return dict(index=i, setup=setup, strict=deepcopy(waiting), local=deepcopy(local), released=ordinary)


class ReviewTest(unittest.TestCase):
    def test_negative_controls(self):
        validate(example(), 0)
        for fields, replacement in [
            (("record", "order", "tick"), 920),
            (("record", "order", "signal", "received"), 1120),
            (("record", "order", "signal", "source"), 12),
            (("record", "order", "local", "options"), ["protect"]),
            (("record", "order", "transfers"), [dict(unit=4, to=0, **{"from": 2})]),
            (("effect", "rival"), 1020),
            (("effect", "motion"), 1015),
            (("travel", 0, "firstAt"), 1032),
            (("changed",), []),
            (("assigned", 0, "slot"), 1),
            (("ending", "losses"), 1500),
        ]:
            with self.subTest(fields=fields):
                r = example()
                d = r["local"]
                for k in fields[:-1]:
                    d = d[k]
                d[fields[-1]] = replacement
                with self.assertRaises(ValueError):
                    validate(r, 0)

    def test_omitted_order_is_not_a_new_order(self):
        r = example()
        z = r["local"]
        z["without"], z["assigned"] = z["assigned"], []
        z["omitted"], z["replacements"] = z["replacements"], []
        validate(r, 0)
        self.assertEqual(value(r, "local")["assigned"], 0)
        self.assertEqual(value(r, "local")["changed"], 1)

    def test_missing_motion_and_missing_response(self):
        r = example()
        r["local"]["travel"][0].update(firstAt=None, max=0)
        validate(r, 0)
        self.assertEqual(value(r, "local")["moving"], 0)
        r["strict"]["digest"] = "f" * 64
        with self.assertRaises(ValueError):
            validate(r, 0)

    def test_resamples_whole_seeds(self):
        rows = [example(i) for i in range(64)]
        for i in range(1, 64, 2):
            rows[i]["local"] = deepcopy(rows[i]["strict"])
            rows[i]["local"]["record"]["rule"] = dict(RULE, fallback="local")
        result = summary(rows)
        self.assertEqual(result["ci95"], [0.5, 0.5])
        self.assertEqual(result["all"]["change"]["score"]["mean"], 0)
        rows[0], rows[1] = rows[1], rows[0]
        with self.assertRaises(ValueError):
            summary(rows)


if __name__ == "__main__":
    unittest.main()
