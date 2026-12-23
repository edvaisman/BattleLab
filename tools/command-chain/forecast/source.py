"""Reconstitute each original training row before reading only the allowed inputs."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path

from field_archive import PROOF, lines, recover, save
from field_credit import PIN, RELEASED, SMALL, checksum, encode, fixtures, read, validate
from field_verify import get, require, unpack

DEST = PROOF / 'forecast'
COUNTS = dict(fit=3054, tune=751, retrospective=753, transfer=144)
ORDER = 'tick slot side duty labels prior memory scores selected obs'.split()


def partition(job):
    if job['id'] not in SMALL:
        return 'transfer'
    k = job['seed'] % 1000
    return 'fit' if k < 64 else 'tune' if k < 80 else 'retrospective'


def inputs(d):
    obs = d['obs']
    require(set(obs) == {'context', 'groups', 'plans'} and
            1 <= len(obs['groups']) and 2 <= len(obs['plans']) == len(d['labels']),
            'Invalid commander interface')
    for rows, width in (([obs['context']], 32), ([d['prior']], 24),
                        (obs['groups'], 40), (obs['plans'], 56)):
        require(all(len(row) == width and all(type(v) in (int, float) and isfinite(v) for v in row)
                    for row in rows), 'Invalid commander tensor')
    # Deliberately no selected option, score, tick, report log or updated recurrent state.
    return [obs['context'] + d['prior'], obs['groups'], obs['plans']]


def digest(x):
    # Canonicalise numbers and make the duplicate check insensitive to row permutations.
    c, g, p = x
    def cast(values):
        return [float(v) if v else 0. for v in values]
    canonical = [cast(c), sorted(map(cast, g)), sorted(map(cast, p))]
    return sha256(encode(canonical).encode()).digest()


def extract(raw, jobs, pin, dest):
    supplemental = []
    for r in read(raw, jobs, pin):
        if 'decision' in r:
            supplemental.append([r['decision'][k] for k in ('prior', 'memory', 'obs')])
    parts = [lines(dest / f'inputs-{i//320+1}.jsonl.gz', supplemental[i:i+320])
             for i in range(0, len(supplemental), 320)]
    save(dest / 'inputs.json', (json.dumps(parts, indent=2)+'\n').encode())


def restore(folder, supplemental, jobs, source):
    ledger = get(folder / 'report.json')['ledger'][-1]
    require(ledger['source'] == source, 'Unexpected input policy')
    stripped = unpack(folder, get(folder / 'menus.json'))
    extra = iter(unpack(supplemental, get(supplemental / 'inputs.json')))
    proof = sha256()
    for job, r in zip(jobs, stripped, strict=True):
        r['weights'] = source
        if 'decision' in r:
            d = r['decision']
            d['prior'], d['memory'], d['obs'] = next(extra)
            require(set(d) == set(ORDER), 'Unexpected decision fields')
            r['decision'] = {k: d[k] for k in ORDER}
        validate(job, r, source)
        proof.update((encode(r)+'\n').encode())
        if 'decision' in r:
            yield r
    require(next(extra, None) is None and proof.hexdigest() == ledger['data'],
            'Original data hash did not match')


def load(raw=None):
    require(checksum(RELEASED) == PIN, 'Changed reference')
    parts = {k: [] for k in COUNTS}
    worlds, seen = {}, {}
    source = PIN
    for rnd in range(1, 4):
        name = f'round{rnd}'
        jobs = list(fixtures('train'+str(rnd)))
        if raw is not None:
            extract(raw / name / 'menus', jobs, source, DEST / name)
        for r in restore(PROOF / name, DEST / name, jobs, source):
            x = inputs(r['decision'])
            key = digest(x)
            split = partition(r)
            require(worlds.setdefault(r['seed'], split) == split, 'Seed crosses split')
            require(seen.setdefault(key, split) == split, 'Identical input crosses split')
            # Only these three terminal labels ever enter fitting.
            y = [[b['score'], b['control'], b['strength']] for b in r['branches']]
            parts[split].append((x, y, r['decision']['selected'], key.hex()))
        source = sha256(recover(PROOF / name / 'head.json')).hexdigest()
        require(source == get(PROOF / name / 'report.json')['output'], 'Policy chain changed')
    require({k: len(v) for k, v in parts.items()} == COUNTS, 'Split count mismatch')
    return parts


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--archive', type=Path)
    splits = load(ap.parse_args().archive)
    for name, examples in splits.items():
        print(name, len(examples), len({e[3] for e in examples}), 'menus and unique inputs',
              Counter(len(e[1]) for e in examples))
