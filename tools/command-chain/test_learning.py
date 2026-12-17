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

    def test_calibration_keeps_the_encoder_and_rejects_misaligned_observations(self):
        import copy
        from learn import Actor, WIDTHS, bundle, encode
        from preferences import decode, fit, prepare
        import torch
        torch.manual_seed(244)
        torch.set_num_threads(1)
        torch.set_default_dtype(torch.float64)
        reference = {k: Actor(h) for k, h in WIDTHS.items()}
        initial = bundle(reference)
        actors = decode(encode(initial).encode())
        self.assertEqual(bundle(actors), initial)
        for name, actor in actors.items():
            context, team = torch.zeros(1, 32), torch.zeros(1, 1, 40)
            plans = torch.eye(56)[:3].unsqueeze(0)
            memory = torch.zeros(1, WIDTHS[name])
            with torch.no_grad():
                logits, _, state = actor(context, team, torch.ones(1, 1, dtype=torch.bool),
                                         plans, torch.ones(1, 3, dtype=torch.bool), memory)
            best = int(logits.argmax())
            row = dict(memory=memory[0].tolist(), next=state[0].tolist(),
                       logits=logits[0].tolist(), advantage=.7,
                       obs=dict(context=context[0].tolist(), groups=team[0].tolist(), plans=plans[0].tolist()),
                       chosen=best, alternative=(best+1) % 3)
            broken = copy.deepcopy(row)
            broken['next'][0] += .04
            with self.assertRaisesRegex(ValueError, 'inference mismatch'):
                prepare(actor, [broken])
            dataset, _ = prepare(actor, [row]*16)
            trained = fit(actor, dataset, torch.arange(12), torch.arange(12, 16), 4)
            self.assertGreater(trained['selected']['epoch'], 0)
            self.assertLess(trained['selected']['validation_loss'], trained['history'][0]['validation_loss'])
            layers = bundle(actors)[name]
            self.assertNotEqual(initial[name]['actor'], layers['actor'])
            for key in ('recurrent', 'input', 'group', 'groupGate', 'plan', 'planGate'):
                self.assertEqual(initial[name][key], layers[key])
            tie = dict(row, advantage=0)
            dataset, _ = prepare(reference[name], [tie]*6)
            with self.assertRaisesRegex(ValueError, 'No non-tied'):
                fit(reference[name], dataset, torch.arange(3), torch.arange(3, 6))

    def test_rotation_report_rejects_unmatched_openings(self):
        from copy import deepcopy
        from training_report import compare_rotation, describe
        row = dict(step=1, before='shared', choices={'general/press': 1, 'commander/drive': 2},
                   matches=[['v3_district', 100, 2111, 1, 'alone', True],
                            ['neon_salt_plain_standard', 101, 3410, 0, 'capture', False]],
                   fixtures=[['fair', 1, '4'*16], [None, None, None]],
                   general=dict(decisions=1, entropy=.2, max_logit_error=2e-6),
                   commander=dict(decisions=2, entropy=.1, max_logit_error=3e-6))
        metrics = describe([row])
        self.assertEqual(metrics['opponents'], {'fair':1, 'self':1})
        self.assertEqual(metrics['matched'], {'fair':1})
        self.assertEqual(metrics['ticks'], 5521)
        self.assertEqual(metrics['policies']['commander']['choices'], {'drive':2})
        test = deepcopy(row)
        test['matches'][1][3] = 2
        self.assertEqual(compare_rotation([row], [test])['first_batch']['different_winner'], 1)
        test['fixtures'][0][2] = '6'*16
        with self.assertRaisesRegex(ValueError, 'opening mismatch'):
            compare_rotation([row], [test])
        test = deepcopy(row)
        test['matches'][1][1] = 102
        with self.assertRaisesRegex(ValueError, 'Unpaired'):
            compare_rotation([row], [test])
        row['general']['max_logit_error'] = float('nan')
        with self.assertRaisesRegex(ValueError, 'inference drift'):
            describe([row])

    def test_frozen_profiles(self):
        """One development batch tests the real learner. No selected weights."""
        from schedule import field_manifest, profile_fixture
        pool = field_manifest()
        expected = sorted((p, i) for p in pool['profiles'] for i in (0, 1))
        for start in range(0, 100, 10):
            block = [profile_fixture(i, pool, 299) for i in range(start, start + 10)]
            self.assertEqual(sorted((q['rival'], q['rivalSeat']) for q in block), expected)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'profiles'
            subprocess.run([sys.executable, '-B', 'tools/command-chain/learn.py', '--out', str(path),
                            '--profiles', '--curriculum', 'ridge', '--feedback', 'decision',
                            '--steps', '1', '--epochs', '1', '--batch', '10', '--seed', '299',
                            '--first', '8951000', '--workers', '2'], check=True)
            verify(path, 1)
            cfg = path / 'config.json'
            config = json.loads(cfg.read_bytes())
            self.assertEqual(config['opponents'], pool)
            log = path / 'progress.jsonl'
            row = json.loads(log.read_bytes())
            self.assertEqual(sorted((p, i) for p, i, _ in row['fixtures']), expected)
            self.assertTrue(all(not m[-1] for m in row['matches']))
            before = cfg.read_bytes()
            config['opponents']['sha256'] = '0' * 64
            cfg.write_text(json.dumps(config))
            with self.assertRaisesRegex(ValueError, 'field revision'):
                verify(path, 1)
            cfg.write_bytes(before)
            row['fixtures'][0][1] ^= 1
            log.write_text(json.dumps(row))
            with self.assertRaisesRegex(ValueError, 'opponent mismatch'):
                verify(path, 1)

    def test_league_ledger(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'league'
            cmd = [sys.executable, '-B', 'tools/command-chain/learn.py', '--out', str(path),
                   '--league', '--feedback', 'decision', '--steps', '1', '--batch', '12',
                   '--first', '8099500', '--workers', '1']
            subprocess.run(cmd, check=True)
            verify(path, 1)
            log = path / 'progress.jsonl'
            r = json.loads(log.read_bytes())
            self.assertTrue(any(x[0] == 'fair' for x in r['fixtures']))
            self.assertTrue(any(x[0] == 'command-rules' for x in r['fixtures']))
            r['fixtures'][0][0] = 'full-board'
            log.write_text(json.dumps(r) + '\n')
            with self.assertRaisesRegex(ValueError, 'opponent mismatch'):
                verify(path, 1)

    def test_feedback_and_opponent_rotation(self):
        from learn import MIXED, Actor, bundle, rollout, WIDTHS
        from schedule import fixture
        import torch
        torch.set_num_threads(1)
        torch.set_default_dtype(torch.float64)
        torch.manual_seed(243)
        policy = bundle({k: Actor(h) for k, h in WIDTHS.items()})
        for slot, board in enumerate(MIXED):
            block = [fixture(i, MIXED, True) for i in range(slot, 12*len(MIXED), len(MIXED))]
            self.assertEqual(sum(g['matched'] for g in block), 4 if board == 'v3_district' else 0)
            for rival in ('fair', 'command-rules'):
                seats = [g['rivalSeat'] for g in block if g.get('rival') == rival]
                self.assertGreater(len(seats), 0)
                self.assertEqual(seats.count(0), seats.count(1))

        base = dict(id='neon_salt_plain_standard', seed=8099000, sampleSeed=243, sameOpening=False)
        jobs = [dict(base, model=policy), dict(base, feedback='decision')]
        jobs.extend(dict(base, rival=rival, rivalSeat=side, feedback='decision')
                    for rival in ('fair', 'command-rules') for side in (0, 1))
        jobs.append(dict(base, id='v3_district', matched=True, sameOpening=True,
                         rival='fair', rivalSeat=0, feedback='decision'))
        with subprocess.Popen(['node', '--import', 'tsx', 'tools/command-chain/rollout.ts'],
                              text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as worker:
            past, live, *others = rollout(worker, jobs)
        self.assertEqual(len(others[-1]['common']), 16)
        for g in others:
            # Only sampled sides have actions in the training stream.
            self.assertLessEqual(len(g['general']), 1)
            self.assertGreater(sum(g['choices'].values()), 0)
            if g.get('common'):
                self.assertTrue(all(row['tick'] > 20 for role in WIDTHS for path in g[role] for row in path))
        deltas = []
        for role in WIDTHS:
            for a, b in zip(past[role], live[role], strict=True):
                for l, r in zip(a, b, strict=True):
                    deltas.append(abs(l.pop('reward') - r.pop('reward')))
        self.assertGreater(max(deltas), 1e-6)
        self.assertEqual(live, past, 'Feedback must not change a single choice, input or logit')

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
