"""Small reproducibility and tamper tests using the actual simulator and CPU learner."""
import json
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest

from freeze import verify, frozen


class CommandLearning(unittest.TestCase):
    def test_demos_transfer_and_tamper_detection(self):
        from demos import generate
        from distill import read_demos, train
        from learn import Actor, initialize, WIDTHS
        import torch
        with tempfile.TemporaryDirectory() as tmp:
            data, models = (Path(tmp)/p for p in ('data', 'models'))
            # Exercise the real worker, including both seats, noise and a
            # whole validation block. Keep complete-game work out of Vitest.
            generate(data, workers=2, blocks=2)
            index = (data/'index.json').read_bytes()
            generate(data, workers=1, blocks=2)
            self.assertEqual(index, (data/'index.json').read_bytes())
            bad = json.loads(index)
            bad[0]['sha256'] = ''
            with self.assertRaisesRegex(ValueError, 'checksum'):
                read_demos(data, bad)
            train(data, models, seed=242, epochs=2, held=12)
            actors = torch.nn.ModuleDict({k: Actor(h) for k, h in WIDTHS.items()})
            policy = models/'teacher.pt'
            checksum = initialize(actors, policy)
            self.assertEqual(checksum, json.loads((models/'report.json').read_text())['sha256'])
            run = Path(tmp)/'fit'
            cmd = [sys.executable,'-B','tools/command-chain/learn.py','--curriculum','quick',
                   '--first','7105000','--seed','242','--batch','4','--steps','1',
                   '--workers','1','--out',str(run),'--init',str(policy)]
            subprocess.run(cmd, check=True)
            self.assertEqual(verify(run,0).read_bytes(), (models/'policy.json').read_bytes())
            self.assertNotEqual(verify(run,1).read_bytes(), (models/'policy.json').read_bytes())
            saved = torch.load(policy, weights_only=True)
            saved['actors']['general.logit.bias'][0] += 1
            torch.save(saved, policy)
            with self.assertRaisesRegex(ValueError, 'checksum'):
                initialize(actors, policy)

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
