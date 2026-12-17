"""Small end-to-end reproducibility test. Requires the offline trainer."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from training_log import record
from select_checkpoint import finalists, score, DISTRICT, SALT, BELLS


class SelfPlay(unittest.TestCase):
    def test_checkpoint_ranking(self):
        def trial(step, wins, salt, bells):
            def count(n):
                return [n, 0, 24 - n]
            return dict(update=step, win_draw_loss={DISTRICT: count(wins), SALT: count(salt),
                                                     BELLS: count(bells)})
        rows = [trial(0, 24, 24, 24), trial(20, 14, 12, 9), trial(40, 14, 15, 9),
                trial(60, 14, 15, 9), trial(80, 14, 15, 7), trial(100, 13, 24, 24)]
        leaders = finalists(rows)
        self.assertEqual([r['update'] for r in leaders], [40, 60])
        self.assertEqual(max(leaders, key=score)['update'], 40)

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
            partial = run('split', 1, 1)
            # Simulate loss of power between replacing latest.pt and
            # finishing its progress line. The checkpoint owns that line.
            progress = partial / 'progress.jsonl'
            progress.write_bytes(progress.read_bytes()[:17])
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
            ledger = record(two, 1)
            self.assertEqual(ledger, record(one, 1))
            self.assertEqual(ledger['games'], 8)
            self.assertEqual(ledger['selected_games'], 4)
            self.assertEqual(ledger['selected_decisions'], rows[0]['decisions'])
            self.assertNotEqual(ledger['deployed_sha256'], ledger['initial_sha256'])
            (two / 'policy-0001.json').write_bytes(b'{}')
            with self.assertRaisesRegex(ValueError, 'Broken checkpoint chain'):
                record(two, 1)


if __name__ == '__main__':
    unittest.main()
