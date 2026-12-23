"""Publish the complete paired match and alternate-order ledgers in stable order."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import gzip
import json
from field_credit import PIN, RELEASED, checksum, encode, fixtures, read
from field_compare import matchups, policy, select, record

PROOF = Path('benchmarks/v3/chain/field-credit')


def save(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    if path.exists() and data != path.read_bytes():
        raise ValueError(f'Refusing to overwrite {path}')
    path.write_bytes(data)


def lines(path, rows):
    data = ''.join(encode(r)+'\n' for r in rows).encode()
    # Do not write the local date or machine identifier.
    blob = bytearray(gzip.compress(data, compresslevel=9, mtime=0))
    blob[9] = 255
    if gzip.decompress(blob) != data:
        raise ValueError('Broken archive')
    save(path, bytes(blob))
    return dict(rows=len(rows), file=path.name, sha256=sha256(data).hexdigest())


def recover(path):
    model = json.loads(RELEASED.read_bytes())
    head = json.loads(path.read_bytes())
    if checksum(RELEASED) != PIN or head['base'] != PIN or set(head['layers']) != {'actor', 'logit'}:
        raise ValueError('Unexpected head')
    for name, values in head['layers'].items():
        if len(values) != len(model['commander'][name]) or not all(abs(v) <= 100 for v in values):
            raise ValueError('Unexpected layer')
        model['commander'][name] = values
    data = encode(model).encode()
    if sha256(data).hexdigest() != head['team']:
        raise ValueError('Cannot reconstruct frozen pair')
    return data


def training(root, out, rnd):
    source = policy(root, f'round{rnd}')
    report = json.loads(source.with_name('report.json').read_bytes())
    model = json.loads(source.read_bytes())
    head = {k: model['commander'][k] for k in ('actor', 'logit')}
    dest = out/f'round{rnd}'
    save(dest/'head.json', encode(dict(base=PIN, team=checksum(source), layers=head)).encode())
    if recover(dest/'head.json') != source.read_bytes():
        raise ValueError('Recovered pair differs')
    save(dest/'report.json', (json.dumps(report, indent=2)+'\n').encode())

    pin = report['ledger'][-1]['source']
    ledger, digest = [], sha256()
    for r in read(source.parent/'menus', list(fixtures(f'train{rnd}')), pin):
        digest.update((encode(r)+'\n').encode())
        # Store the orders and outcomes, omitting tensors reproduced by the worker.
        if 'decision' in r:
            for k in ('obs','prior','memory'):
                del r['decision'][k]
        r.pop('weights')
        ledger.append(r)
    if report['ledger'][-1]['data'] != digest.hexdigest():
        raise ValueError('Raw training data changed')
    manifest = []
    for i in range(0,len(ledger),576):
        manifest.append(lines(dest/f'menus-{i//576+1}.jsonl.gz', ledger[i:i+576]))
    save(dest/'menus.json', (json.dumps(manifest, indent=2)+'\n').encode())
    print(dest, len(ledger), checksum(source))


def games(root, out, stage, team):
    rows = matchups(root,stage,team)
    dest = out/stage
    manifest = []
    for i in range(0, len(rows), 480):
        manifest.append(lines(dest/f'{team}-{1+i//480}.jsonl.gz', rows[i:i+480]))
    save(dest/(team+'.json'), (json.dumps(dict(**record(rows), files=manifest), indent=2)+'\n').encode())
    print(stage, team, len(rows))


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path)
    parser.add_argument('--out',type=Path,default=PROOF)
    parser.add_argument('--through',type=int,choices=(1,2,3),default=3)
    parser.add_argument('--stage',choices=['training','selection','results'],default='training')
    cfg = parser.parse_args()
    if cfg.stage == 'training':
        for rnd in range(1,cfg.through+1):
            training(cfg.root,cfg.out,rnd)
    elif cfg.stage == 'selection':
        choice = select(cfg.root)
        for team in choice['development']:
            games(cfg.root,cfg.out,'dev',team)
        save(cfg.out/'selection.json',(cfg.root/'selection.json').read_bytes())
    else:
        for stage, teams in [('dev',['once']), ('primary',['released','candidate','rules']),
                             ('transfer',['released','candidate'])]:
            for team in teams:
                games(cfg.root,cfg.out,stage,team)
                if team in ('once','candidate','rules'):
                    name=f'{stage}-{team}.json'
                    save(cfg.out/name,(cfg.root/name).read_bytes())
