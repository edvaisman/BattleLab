"""Fit action-conditioned outcome predictors. Keep check labels out of model selection."""
from argparse import ArgumentParser
import gzip
from hashlib import sha256
import json
from math import inf, isfinite, sqrt
from pathlib import Path
from time import monotonic

import torch

from field_archive import save
from field_credit import checksum
from field_verify import get, require
from .collect import ROOT
from .model import (SEED, WIDTHS, THRESHOLD, Mission, batch, flat_bytes, objective,
                    pair_loss, restore, stable, utility)
from .source import load, DATA

PASSES = 16
SIZE = 128
RUNS = {**{'w'+str(h): h for h in WIDTHS}, 'named': WIDTHS[0], 'permuted': WIDTHS[0]}
FIT = ROOT / 'fits'


def output(model, data):
    with torch.inference_mode():
        return torch.cat([model(data.rows(ix)) for ix in torch.arange(len(data.legal)).split(SIZE)])


def error(model, data):
    return float(pair_loss(utility(output(model, data))-utility(data.labels), data.legal))


def fit(name, train, tune, epochs=PASSES):
    stable()
    width = RUNS[name]
    model = Mission(width, name == 'named')
    params = sum(p.numel() for p in model.parameters())
    if name == 'permuted':
        train = train.scrambled()
    opt = torch.optim.AdamW(model.parameters(), lr=.001*sqrt(WIDTHS[0]/width), weight_decay=.01)
    decay = torch.optim.lr_scheduler.CosineAnnealingLR(opt, epochs, eta_min=.00003)
    order = torch.Generator().manual_seed(SEED)
    log, best, pin = [], inf, None
    start = monotonic()
    for epoch in range(1, epochs+1):
        total = 0.
        model.train()
        for ix in torch.randperm(len(train.legal), generator=order).split(SIZE):
            d = train.rows(ix)
            opt.zero_grad(set_to_none=True)
            loss = objective(model(d), d)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1., error_if_nonfinite=True)
            opt.step()
            total += len(ix)*loss.item()
        model.eval()
        metric = error(model, tune)
        value = total/len(train.legal)
        require(isfinite(value) and isfinite(metric), 'Nonfinite error')
        log.append(dict(epoch=epoch, objective=value, tune=metric))
        print(name, params, epoch, f'{value:.8f}', f'{metric:.8f}', f'{monotonic()-start:.1f}s', flush=True)
        if metric < best:
            best = metric
            pin = flat_bytes(model)
        decay.step()
    require(error(restore(width, pin, name == 'named'), tune) == best, 'Roundtrip changed validation')
    return dict(name=name, width=width, parameters=params, history=log, sha256=sha256(pin).hexdigest(),
                chosen=min(log, key=lambda x: x['tune'])), pin


def select(reports):
    by_name = {r['name']: r for r in reports}
    require(len(RUNS) == len(reports) and by_name.keys() == RUNS.keys(), 'Missing run')
    valid = [by_name['w'+str(width)] for width in WIDTHS]
    return min(valid, key=lambda r: (r['chosen']['tune'], r['width'], r['chosen']['epoch']))


def verify(report, blob):
    name = report['name']
    require(len(blob) == 4*report['parameters'] and sha256(blob).hexdigest() == report['sha256']
            and RUNS[name] == report['width'] and [r['epoch'] for r in report['history']] ==
            list(range(1, PASSES+1)) and report['chosen'] == min(report['history'], key=lambda x: x['tune']),
            'Checkpoint or report changed')
    return restore(report['width'], blob, name == 'named')


def freeze(blob):
    # Shard only the selected policy. Every fit has a digest, and all can
    # be rebuilt with the saved data, training order and environment.
    parts = []
    for i in range(0, len(blob), 320_000):
        raw = blob[i:i+320_000]
        path = FIT / f'policy-{i//320_000:02d}.f32.gz'
        zipped = bytearray(gzip.compress(raw, compresslevel=9, mtime=0))
        zipped[9] = 255
        require(gzip.decompress(zipped) == raw, 'Broken shard')
        save(path, bytes(zipped))
        parts.append(dict(file=path.name, sha256=sha256(raw).hexdigest()))
    return parts


def released_selection():
    desc = get(FIT / 'selection.json')
    report = select(desc['runs'])
    require(desc['threshold'] == THRESHOLD and desc['source'] == checksum(DATA / 'source.json')
            and desc['selected'] == report['name'] and desc['sha256'] == report['sha256']
            and desc['batch'] == SIZE and desc['seed'] == SEED, 'Different model or protocol')
    blob = bytearray()
    for i, part in enumerate(desc['parts']):
        require(part['file'] == f'policy-{i:02d}.f32.gz', 'Unexpected shard')
        raw = gzip.decompress((FIT / part['file']).read_bytes())
        require(sha256(raw).hexdigest() == part['sha256'], 'Changed weights')
        blob.extend(raw)
    model = verify(report, bytes(blob))
    return report, bytes(blob), model


def train_all(folder):
    stable()
    source = load()
    train, tune = batch(source['fit']), batch(source['tune'])
    reports = []
    for name in RUNS:
        desc, weight = folder / (name+'.json'), folder / (name+'.f32')
        if not desc.exists():
            report, blob = fit(name, train, tune)
            saved = dict(**report, source=checksum(DATA / 'source.json'))
            save(weight, blob)
            save(desc, (json.dumps(saved, indent=2)+'\n').encode())
        item = get(desc)
        require(item['name'] == name and item['source'] == checksum(DATA / 'source.json'), 'Training set')
        require(error(verify(item, weight.read_bytes()), tune) == item['chosen']['tune'], 'Changed fit')
        reports.append(item)
    chosen = select(reports)
    pieces = freeze((folder / (chosen['name']+'.f32')).read_bytes())
    control = float(pair_loss(utility(tune.labels), tune.legal))
    result = dict(source=checksum(DATA / 'source.json'), seed=SEED, batch=SIZE, threshold=THRESHOLD,
                  torch=str(torch.__version__), train=len(train.legal), tune=len(tune.legal),
                  zeroDifference=control, selected=chosen['name'], sha256=chosen['sha256'],
                  parts=pieces, runs=reports)
    save(FIT / 'selection.json', (json.dumps(result, indent=2)+'\n').encode())
    require(released_selection()[0] == chosen, 'Wrong selection')
    print('Frozen', chosen['name'], chosen['chosen'], chosen['sha256'])


if __name__ == '__main__':
    ap = ArgumentParser(description=__doc__)
    ap.add_argument('folder', type=Path)
    train_all(ap.parse_args().folder)
