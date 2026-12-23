from copy import deepcopy
from unittest import TestCase
import orchard_report as o


class Orchard(TestCase):
    def test_all_starts_and_unauthorized_requests(self):
        rows = o.load(o.FILE)
        report = o.audit(rows)
        self.assertEqual(report["spread"]["status"], {"blocked": 2, "refused": 21, "accepted": 9})
        self.assertEqual(report["spread"]["wins"], 17)
        self.assertEqual(report["delegate"]["wins"], 19)
        self.assertEqual(report["original"]["wins"], 16)
        for k in ("duplicate", "prefix", "wrong_seat", "flip", "displaced", "receipt"):
            changed = deepcopy(rows)
            if k == "duplicate":
                changed[-1] = changed[-2]
            if k == "prefix":
                changed[2]["prefix"] = changed[3]["prefix"]
            if k == "wrong_seat":
                changed[2]["orders"][0][0] = "m_3"
            if k == "flip":
                changed[4]["winner"] = 0
            if k == "displaced":
                changed[2]["firstMotion"] = 410
            if k == "receipt":
                next(r for r in changed if r["status"] == "refused")["status"] = "accepted"
            with self.assertRaises(ValueError, msg=k):
                o.audit(changed)
