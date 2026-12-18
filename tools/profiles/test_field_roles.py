"""Mutation checks for the fixed Relay, rider and Ridge records."""
import copy
import gzip
import json
import unittest

from field_roles import NEW, OLD, ROOT, verify


class Controls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.base = json.loads(gzip.decompress((ROOT / "v6/fields.json.gz").read_bytes()))

    def test_all_listings(self):
        data = verify(self.base)
        self.assertEqual(data["previous"]["complete"], 767)
        self.assertEqual(data["recovery"]["complete"], 768)
        self.assertEqual(data["maps"], [31000003, 31000002])
        self.assertEqual(data["firstCommander"]["flips"],
                         [[0, 0, 5], [0, 1, 10], [1, 0, 13], [1, 1, 11], [2, 1, 1]])

    def rejected(self, change):
        data = copy.deepcopy(self.base)
        change(data)
        with self.assertRaises((AssertionError, ValueError)):
            verify(data)

    def test_missing_old_failure(self):
        self.rejected(lambda d: d[OLD]["peer-commanders"].pop(1))

    def test_duplicate_start(self):
        def alter(d):
            games = d[NEW]["mixed-general"]
            games[-1] = games[0]
        self.rejected(alter)

    def test_changed_frozen_pair(self):
        self.rejected(lambda d: d[OLD]["challenge-pair"][5]["result"][1].update(digest="0"*16))

    def test_bad_finish(self):
        self.rejected(lambda d: d[NEW]["peer-commanders"][1]["result"][1].update(tick=4795))

    def test_changed_contact(self):
        self.rejected(lambda d: d["race"][1]["steps"][1]["frames"][1]["side0"].update(interrupts=1))

    def test_wrong_field_in_shared_link(self):
        self.rejected(lambda d: d["player"][0].update(suffix="?field="+OLD))

    def test_no_choice_cannot_change_orders(self):
        self.rejected(lambda d: d[NEW]["shift-pair"][0]["first"]["base"].update(choices="0"*16))

    def test_changed_first_observation_in_one_listing(self):
        self.rejected(lambda d: d[NEW]["shift-rules"][39]["all"]["proof"][1]["attempts"][0].update(input="0"*16))

    def test_changed_recurrent_step(self):
        self.rejected(lambda d: d["first-choice"][3]["choices"][0].update(memory="0"*16))

    def test_missing_body(self):
        self.rejected(lambda d: d["replays"][1]["changed"][1]["points"].pop())

    def test_winner_only_map(self):
        self.rejected(lambda d: d["replays"].pop())


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Keep verification assertions enabled")
    unittest.main()
