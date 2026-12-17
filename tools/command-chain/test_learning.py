"""Small reproducibility and tamper tests using the actual simulator and CPU learner."""
import json
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest

from freeze import verify, frozen


class CommandLearning(unittest.TestCase):
    def test_workers_resume_and_consistency(self):
        with tempfile.TemporaryDirectory() as tmp:
            a, b = (Path(tmp) / name for name in ('restarted', 'continuous'))

            def fit(out, steps, workers, resume=False):
                cmd = [sys.executable, '-B', 'tools/command-chain/learn.py', '--out', str(out),
                       '--curriculum', 'quick', '--steps', str(steps), '--batch', '4',
                       '--first', '4650000', '--workers', str(workers)]
                if resume:
                    cmd.append('--resume')
                subprocess.run(cmd, check=True)

            fit(a, 2, 2)
            log = a / 'progress.jsonl'
            # A power interruption after saving the optimizer but mid-log.
            log.write_bytes(log.read_bytes()[:-25])
            fit(a, 3, 1, resume=True)
            fit(b, 3, 3)
            for i in range(4):
                self.assertEqual(verify(a, i).read_bytes(), verify(b, i).read_bytes())
            start = json.loads(frozen(verify(a, 0)))
            last = json.loads(frozen(verify(a, 3)))
            for name, count in [('general', 32243), ('commander', 13587)]:
                self.assertEqual(sum(map(len, last[name].values())), count)
                self.assertNotEqual(start[name], last[name])
                for key in ['group', 'plan', 'input', 'recurrent', 'actor']:
                    self.assertNotEqual(start[name][key], last[name][key])
            rows = [json.loads(line) for line in log.read_text().splitlines()]
            self.assertTrue(any(game[-1] for r in rows for game in r['matches']))
            self.assertTrue(any(not game[-1] for r in rows for game in r['matches']))
            rows[0]['matches'][0][-1] = not rows[0]['matches'][0][-1]
            log.write_text(''.join(json.dumps(line)+'\n' for line in rows))
            with self.assertRaisesRegex(ValueError, 'game mismatch'):
                verify(a, 3)
            (b / 'policy-0001.json').write_bytes(b'{}')
            with self.assertRaisesRegex(ValueError, 'checkpoint chain'):
                verify(b, 3)


if __name__ == '__main__':
    unittest.main()
