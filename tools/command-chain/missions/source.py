"""Partition whole worlds and derive physical consequences from the last pre-order tick."""
from argparse import ArgumentParser
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from itertools import islice
import json
from pathlib import Path
from struct import pack

from field_archive import lines, save
from field_credit import PIN, RELEASED, checksum, encode
from field_verify import get, require, unpack
from .collect import ROOT, records, schedule, verify

DATA = ROOT / 'data'
PARTS = ('fit', 'tune', 'check')
TACTICS = 'continue deploy near drive spread combine rotate sweep search'.split()


def partition(seed):
    offset = seed % 1000
    require(0 <= offset < 512, 'Unknown world')
    return 'fit' if offset < 384 else 'tune' if offset < 448 else 'check'


def signature(f):
    """Compare exactly what float32 inference can see, independent of list order.

    A plan is a multiset of (member, proposed work) pairs. Identical members
    whose assignments have been swapped are intentionally indistinguishable.
    """
    def vector(xs):
        return pack('<'+'f'*len(xs), *(x or 0 for x in xs))

    members = [vector(u) for u in f['members']]
    def plan(p):
        return b''.join(sorted(u+vector(o) for u, o in zip(members, p, strict=True)))
    size = pack('<II', len(members), len(f['plans']))
    return sha256(size+vector(f['context'])+b''.join(sorted(plan(p) for p in f['plans']))).digest()


def targets(row, before, arm):
    a = row['seat']
    b = 1-a
    def label(p):
        def delta(name, side):
            return p[name][side] - before[name][side]
        margin = (delta('points', a) - delta('points', b)) / row['target']
        strength = delta('present', a)/row['army'][a] - delta('present', b)/row['army'][b]
        inside = p['inside'] / (p['initial'] * p['duration'])
        outcome = int(p['winner'] == a) - int(p['winner'] == b)
        return [margin, strength, inside, outcome]

    return [v for p in arm['samples'] for v in label(p)]


@dataclass
class Example:
    features: dict
    labels: list
    names: list
    normal: int
    position: tuple
    signature: bytes


def examples(rows):
    """Match the fixed order of the schedule. Never tune on check outcomes."""
    data = {k: [] for k in PARTS}
    counts = {k: Counter() for k in PARTS}
    worlds, seen = {}, {}
    prior = {}
    last = 0
    for i, r in enumerate(rows):
        seed = r['seed']
        split = partition(seed)
        require(PARTS.index(split) >= last, 'Collect all fitting rows before checking overlap')
        last = PARTS.index(split)
        require(worlds.setdefault(seed, split) == split, 'World appears in two partitions')
        if r['rival'] == 'neural-v2':
            digest = r['base']['digest']
            if r['seat'] == 0:
                require(seed not in prior, 'Duplicate mirror')
                prior[seed] = digest
            else:
                require(prior.pop(seed, None) == digest, 'Mirror disagreement')
        c = counts[split]
        c.update(perspectives=1, empty=int(not r['decisions']), skipped=4-len(r['decisions']))
        for d in r['decisions']:
            f = d['features']
            key = signature(f)
            c.update(menus=1, branches=len(d['branches']))
            if seen.setdefault(key, split) != split:
                c.update(excluded=1)
                continue
            label = [targets(r, d['start'], arm) for arm in d['branches']]
            require(all(name in TACTICS for name in d['names']), 'Unrecognized tactic')
            ex = Example(f, label, d['names'], d['index'], (i, d['window']), key)
            data[split].append(ex)
            normal = d['branches'][d['index']]
            others = [a for j, a in enumerate(d['branches']) if j != d['index']]
            c.update(kept=1, alternatives=len(others), multi=int(len(f['members']) > 1),
                     orderDifferences=sum(a['orders'] != normal['orders'] for a in others),
                     movementDifferences=sum(a['motion'] != normal['motion'] for a in others),
                     differentTargets=int(any(y != label[0] for y in label[1:])),
                     earlyResults=int(any(a['samples'][-1]['winner'] >= 0 for a in d['branches'])))
    require(not prior, 'Missing seat of a mirror')
    for s, rows in data.items():
        c = counts[s]
        c['unique'] = len({e.signature for e in rows})
        c['worlds'] = sum(v == s for v in worlds.values())
        require(c['kept'] + c['excluded'] == c['menus'] and c['skipped'] + c['menus'] ==
                4*c['perspectives'], 'Menu accounting')
    return data, {s: dict(c) for s, c in counts.items()}


def archive(run):
    parts, raw = [], sha256()
    source = records(run)
    # Preserve the actual features and every branch. Each part is a
    # stand-alone, checksummed group of eight complete offsets.
    while block := list(islice(source, 192)):
        require(len(block) == 192, 'Incomplete worlds')
        for r in block:
            raw.update((encode(r)+'\n').encode())
        path = DATA / f'rows-{len(parts):02d}.jsonl.gz'
        parts.append(lines(path, block))
    require(len(parts) == 64, 'Missing source')
    manifest = dict(released=PIN, raw=raw.hexdigest(), parts=parts)
    save(DATA / 'source.json', (json.dumps(manifest, indent=2)+'\n').encode())


def restore():
    source = get(DATA / 'source.json')
    raw = sha256()
    require(source['released'] == checksum(RELEASED) == PIN, 'Unexpected release')
    stream = (r for part in source['parts'] for r in unpack(DATA, [part]))
    for job, row in zip(schedule(), stream, strict=True):
        verify(job, row)
        raw.update((encode(row)+'\n').encode())
        yield row
    require(raw.hexdigest() == source['raw'], 'Changed input ledger')


def load(creating=False):
    data, counts = examples(restore())
    sizes = [9216, 1536, 1536]
    require([counts[k]['perspectives'] for k in PARTS] == sizes
            and all(counts[k]['worlds']*2 == n for k, n in zip(PARTS, sizes, strict=True)),
            'Split coverage')
    path = DATA / 'counts.json'
    if creating:
        save(path, (json.dumps(counts, indent=2)+'\n').encode())
    require(get(path) == counts, 'Changed menu counts')
    return data


if __name__ == '__main__':
    ap = ArgumentParser(description=__doc__)
    ap.add_argument('--run', type=Path)
    arg = ap.parse_args()
    if arg.run:
        archive(arg.run)
    load(bool(arg.run))
    print(get(DATA / 'counts.json'))
