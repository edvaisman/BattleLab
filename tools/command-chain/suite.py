"""Run the fixed post-selection schedule. No candidate search or training.

The selected file must already match the player path. Each command writes
its own append-only match table. Resume with the same frozen inputs.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess

from series import generate, play


def schedule():
    # (study, alias, player, opponent, weights)
    hierarchy = [
        ('both', 'neural-v2', 'selected'),
        ('general', 'general', 'selected'),
        ('commanders', 'commanders', 'selected'),
        ('rules', 'command-rules', None),
    ]
    arms = [*hierarchy,
            ('v1', 'neural-v1', None), ('fair', 'fair', None),
            ('untrained', 'both', 'untrained'), ('teacher', 'both', 'teacher'),
            ('memoryless', 'memoryless', 'selected')]
    for alias, player, weight in arms:
        yield 'primary', alias, player, 'fair', weight
    for name, rival in [('fair', 'fair'), ('v1', 'neural-v1'), ('rules', 'command-rules')]:
        yield 'transfer', name, 'neural-v2', rival, 'selected'
    for alias, player, weight in hierarchy:
        yield 'field', alias, player, 'fair', weight


def inputs(selection, files):
    chosen = selection['selected']
    controls = {r['name']:r['weights'] for r in selection['confirmation']}
    if chosen['name'] not in selection['shortlist'] or chosen['weights'] != controls[chosen['name']]:
        raise ValueError('Expected a confirmed self-play pair')
    expected = {'selected':chosen['weights'], 'untrained':controls['untrained'], 'teacher':controls['teacher']}
    hashes = {key:sha256(path.read_bytes()).hexdigest() for key, path in files.items()}
    if expected != hashes or len(set(hashes.values())) != 3:
        raise ValueError('Selection differs from installed pair or a control')
    return hashes


def run(args):
    files = dict(selected=Path('packages/simulation-core/src/v3/chain/weights.json'),
                 teacher=args.frozen/'guided-0.json', untrained=args.frozen/'mixed-0.json')
    data = args.selection.read_bytes()
    pins = inputs(json.loads(data), files)
    args.out.mkdir(parents=True,exist_ok=True)
    trials = list(schedule())
    manifest = json.dumps(dict(weights=pins, selection=sha256(data).hexdigest(), arms=trials),
                          indent=2, sort_keys=True)+'\n'
    record = args.out/'schedule.json'
    if record.exists() and args.resume:
        if record.read_text() != manifest:
            raise ValueError('Evaluation schedule or inputs changed')
    else:
        with record.open('x') as f:
            f.write(manifest)
    for study, name, player, rival, key in trials:
        if inputs(json.loads(args.selection.read_bytes()),files) != pins:
            raise ValueError('A policy changed during evaluation')
        alias = study+'-'+name
        table = args.out/(alias+'.jsonl')
        settings = argparse.Namespace(
            plan=study, out=table, weights=files.get(key), workers=args.workers, resume=args.resume,
            candidate=player, opponent=rival)
        pairs = len(generate(settings))
        print(alias,pairs,'pairs',flush=True)
        play(settings)
        if len(table.read_bytes().splitlines()) != pairs:
            raise ValueError('Wrong number of pairs')
    command = ['node','--import','tsx','tools/command-chain/evaluation.ts','--root',str(args.out)]
    for name,digest in pins.items():
        command += ['--'+name,digest]
    payload = subprocess.check_output(command)
    result = json.loads(payload)
    if result['games'] != 5888:
        raise ValueError('Incomplete evaluation')
    (args.out/'summary.json').write_bytes(payload)
    primary = result['primary']
    print(result['games'], 'games', primary['score'], primary['interval95'],primary['verdict'])


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--selection', type=Path, required=True)
    p.add_argument('--frozen', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--workers', type=int,default=4)
    p.add_argument('--resume', action='store_true')
    options = p.parse_args()
    if options.workers < 1:
        p.error('Use one or more workers')
    run(options)
