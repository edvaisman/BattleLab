"""Small end-to-end reproducibility test. Requires the offline trainer."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class SelfPlay(unittest.TestCase):
    def test_resume_and_parallel_order(self):
        root = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory(dir=root) as folder:
            def run(name, steps, workers, resume=False):
                out = Path(folder) / name
                cmd = [sys.executable, '-B', 'tools/neural/train.py', '--out', str(out),
                       '--curriculum', 'quick', '--steps', str(steps), '--workers', str(workers),
                       '--batch', '4']
                if resume:
                    cmd.append('--resume')
                subprocess.run(cmd, cwd=root, check=True)
                return out
            one = run('full', 2, 2)
            run('split', 1, 1)
            two = run('split', 2, 1, resume=True)
            for i in range(3):
                file = f'policy-{i:04d}.json'
                self.assertEqual((one / file).read_bytes(), (two / file).read_bytes())
            rows = [json.loads(row) for row in (two / 'progress.jsonl').read_text().splitlines()]
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[0]['after'], rows[1]['before'])
            for row in rows:
                self.assertGreater(row['decisions'], 0)
                self.assertNotEqual(row['before'], row['after'])
                self.assertLess(row['max_logit_error'], 2e-5)
                self.assertTrue(all(match[4] for match in row['matches']))


if __name__ == '__main__':
    unittest.main()
