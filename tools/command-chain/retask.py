"""Secondary intervention, run only after freezing the selected policies."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from series import play, DISTRICT


def main(args):
    weights = Path('packages/simulation-core/src/v3/chain/weights.json')
    selected = json.loads(args.selection.read_bytes())['selected']['weights']
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    for board, n, opening in [(DISTRICT,100,'release'), ('peer',40,'free')]:
        for mode in ('rules','selected'):
            if selected != sha256(weights.read_bytes()).hexdigest():
                raise ValueError('Checkpoint changed')
            label = board+'-'+mode
            print(label,n,'seed pairs, three conditions',flush=True)
            learned = mode == 'selected'
            play(argparse.Namespace(
                plan='custom', game=[board], opening=opening, pairs=n, first=32_000_000,
                candidate='both' if learned else 'command-rules', opponent='fair',
                weights=weights if learned else None, out=out/(label+'.jsonl'),
                workers=args.workers, resume=args.resume
            ),'tools/command-chain/shift-worker.ts')
    result = subprocess.check_output([
        'node','--import','tsx','tools/command-chain/shift-summary.ts',
        '--root',str(out),'--selected',selected])
    stats = json.loads(result)
    if stats['games'] != 1680:
        raise ValueError('Incomplete transfer study')
    (out/'summary.json').write_bytes(result)
    for row in stats['studies']:
        print(row['id'],row['mode'],row['all']['effect'])


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--selection', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--workers', type=int, default=4)
    p.add_argument('--resume', action='store_true')
    cfg = p.parse_args()
    if cfg.workers < 1:
        p.error('Use one or more workers')
    main(cfg)
