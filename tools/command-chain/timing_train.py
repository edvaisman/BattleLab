"""Run the predeclared two-level timing pair. Safe to resume after interruption."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse
import json
import subprocess
import sys

from freeze import verify, frozen
from timing_check import BATCH, FIRST, INITIAL, MODES, RAW, SEED, MIXED, WIDTHS, torch
from field_credit import checksum
from field_compare import seal


def verify_pair(root, step, origin=FIRST):
    audit = json.loads((root/'boundaries.json').read_bytes())
    first = []
    result = {}
    for mode in MODES:
        path = root/mode
        config = dict(batch=BATCH, epochs=5, lr=.003, seed=SEED, first=origin,
                      curriculum='mixed', widths=WIDTHS, schedule=MIXED, version=2)
        if mode == 'decision':
            config['feedback'] = mode
        if config != json.loads((path/'config.json').read_bytes()):
            raise ValueError('Changed optimizer or schedule')
        end = verify(path, step)
        lines = [json.loads(x) for x in (path/'progress.jsonl').read_text().splitlines()][:step]
        if lines[0]['before'] != RAW or lines[0]['matches'] != [r['outcome'] for r in audit['games']]:
            raise ValueError('First batch differed from the checked games')
        first.append(lines[0])
        for role in WIDTHS:
            if lines[0][role]['decisions'] != audit['total'][role+'Decisions']:
                raise ValueError('Different choice counts')
        if lines[-1]['after'] != checksum(end):
            raise ValueError('Broken weight chain')
        state = torch.load(path/'latest.pt', map_location='cpu', weights_only=True)
        if state['config'] != config or state['step'] < step or set(state['optimizer']) != set(WIDTHS):
            raise ValueError('Optimizer state missing')
        for role in WIDTHS:
            opt = state['optimizer'][role]
            if (not opt['state'] or any(int(v['step']) != state['step']*config['epochs'] or
                not torch.isfinite(v['exp_avg']).all() or not torch.isfinite(v['exp_avg_sq']).all()
                for v in opt['state'].values())):
                raise ValueError(f'Bad optimizer {mode}/{role}')
        result[mode] = dict(before=lines[0]['before'], after=lines[-1]['after'],
                            games=sum(len(r['matches']) for r in lines),
                            ticks=sum(g[2] for r in lines for g in r['matches']),
                            decisions={k: sum(r[k]['decisions'] for r in lines) for k in WIDTHS},
                            maxLogitError=max(r[k]['max_logit_error'] for r in lines for k in WIDTHS),
                            time=sum(r['seconds'] for r in lines))
    a,b = first
    if (a['choices'] != b['choices'] or a['after'] == b['after'] or any(
            a[k]['mean_abs_return'] == b[k]['mean_abs_return']
            for k in WIDTHS)):
        raise ValueError('No first update contrast or mismatched choices')
    print('verified matched update',step,result,flush=True)
    return result


def train(root, workers, origin=FIRST, check_pair=None, runtime=None):
    torch.set_num_threads(1)
    audit = json.loads((root/'boundaries.json').read_bytes())
    if (audit['initial'] != INITIAL or audit['raw'] != RAW or audit['total']['games'] != BATCH
            or not all(audit['total'][k+'Shifted'] for k in WIDTHS)):
        raise ValueError('First check the two reward clocks with timing_check.py')

    def fit(mode, step):
        path = root/mode
        resume = (path/'latest.pt').is_file()
        if resume and torch.load(path/'latest.pt', map_location='cpu', weights_only=True)['step'] >= step:
            return
        cmd = [sys.executable, str(Path(__file__).resolve().with_name('learn.py')), '--out', str(path), '--feedback', mode,
               '--first', str(origin), '--seed', str(SEED), '--batch', str(BATCH), '--epochs', '5',
               '--lr', '0.003', '--steps', str(step), '--workers', str(workers), '--curriculum', 'mixed']
        if resume:
            cmd.append('--resume')
        with (root/(mode+'.log')).open('a') as log:
            subprocess.run(cmd, stdout=log, check=True, cwd=runtime)

    with ThreadPoolExecutor(2) as pool:
        for step in (1, 20, 40, 100):
            jobs = [pool.submit(fit,mode,step) for mode in MODES]
            for job in jobs:
                job.result()
            stats = verify_pair(root,step,origin)
            if check_pair is not None:
                check_pair(root,step,stats)
            if step == 1:
                continue
            for mode in MODES:
                path = root/mode/f'policy-{step:04d}.json'
                target = root/f'{mode}-{step}.json'
                data = frozen(path)
                if target.exists() and data != target.read_bytes():
                    raise ValueError('Refusing to replace different weights')
                target.write_bytes(data)
                stats[mode]['frozen'] = checksum(target)
            seal(root/f'checked-{step}.json',stats)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--workers', type=int, default=2, help='Number of rollout workers per run')
    args = parser.parse_args()
    if args.workers < 1:
        parser.error('Expected at least one worker per run')
    train(args.out,args.workers)
