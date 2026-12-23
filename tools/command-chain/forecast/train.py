"""Fit from scratch and freeze a width/pass using only the designated tuning menus."""
import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
from time import monotonic

import torch

from field_archive import save
from field_verify import get, require
from .model import (Forecast, SEED, WIDTHS, batch, flat_bytes, objective, pair_loss,
                    restore, stable, utility)
from .source import DEST, load

EPOCHS = 16
SIZE = 96
EXPERIMENTS = {**{f'w{h}': h for h in WIDTHS}, 'no-prior': WIDTHS[0], 'permuted': WIDTHS[0]}


def error(model, data):
    with torch.inference_mode():
        outputs = torch.cat([model(data.rows(i)) for i in torch.arange(len(data.legal)).split(SIZE)])
        return pair_loss(utility(outputs)-utility(data.labels), data.legal).item()


def fit(name, train, tune):
    stable()
    h = EXPERIMENTS[name]
    model = Forecast(h)
    count = sum(p.numel() for p in model.parameters())
    if name == 'no-prior':
        train, tune = train.independent(), tune.independent()
    if name == 'permuted':
        train = train.scrambled()
    # Equivalent menu order and exposure for all four sizes and the controls.
    optimizer = torch.optim.AdamW(model.parameters(), lr=.001*math.sqrt(56/h), weight_decay=.01)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, EPOCHS, eta_min=.00004)
    shuffle = torch.Generator().manual_seed(SEED)
    trace = []
    start = monotonic()
    best = math.inf
    checkpoint = None
    for epoch in range(1, EPOCHS+1):
        loss = 0.
        model.train()
        for ix in torch.randperm(len(train.legal), generator=shuffle).split(SIZE):
            row = train.rows(ix)
            optimizer.zero_grad(set_to_none=True)
            value = objective(model(row), row)
            value.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1., error_if_nonfinite=True)
            optimizer.step()
            loss += value.item()*len(ix)
        model.eval()
        tune_error = error(model, tune)
        require(math.isfinite(tune_error), 'Nonfinite result')
        trace.append(dict(epoch=epoch, objective=loss/len(train.legal), tune=tune_error))
        print(name, count, epoch, f'{trace[-1]["objective"]:.7f}', f'{tune_error:.7f}',
              f'{monotonic()-start:.1f}s', flush=True)
        if tune_error < best:
            best = tune_error
            checkpoint = flat_bytes(model)
        schedule.step()
    require(error(restore(h, checkpoint), tune) == best, 'Reloaded validation differs')
    return dict(name=name, width=h, parameters=count, trace=trace,
                selected=min(trace, key=lambda e: e['tune']), sha256=sha256(checkpoint).hexdigest()), checkpoint


def checked(folder, name):
    report = get(folder / f'{name}.json')
    raw = (folder / f'{name}.f32').read_bytes()
    require(report['name'] == name and report['width'] == EXPERIMENTS[name]
            and report['parameters']*4 == len(raw) and sha256(raw).hexdigest() == report['sha256']
            and [e['epoch'] for e in report['trace']] == list(range(1, EPOCHS+1))
            and report['selected'] == min(report['trace'], key=lambda e: e['tune']),
            'Checkpoint or report changed')
    return report, raw


def select(reports):
    by_name = {rec['name']: rec for rec in reports}
    require(len(by_name) == len(reports) and by_name.keys() == EXPERIMENTS.keys(), 'Missing fit')
    contenders = [by_name['w'+str(h)] for h in WIDTHS]
    return min(contenders, key=lambda x: (x['selected']['tune'], x['width']))


def run(folder):
    stable()
    data = load()
    train, tune = batch(data['fit']), batch(data['tune'])
    reports = []
    for name in EXPERIMENTS:
        desc = folder / f'{name}.json'
        if not desc.exists():
            report, checkpoint = fit(name, train, tune)
            save(folder / f'{name}.f32', checkpoint)
            save(desc, (json.dumps(report, indent=2)+'\n').encode())
        report, raw = checked(folder, name)
        held = tune.independent() if name == 'no-prior' else tune
        model = restore(EXPERIMENTS[name], raw)
        require(error(model, held) == report['selected']['tune'], 'Tuning check failed')
        reports.append(report)
    winner = select(reports)
    proof = dict(seed=SEED, torch=str(torch.__version__), menus=len(train.legal),
                 validation=len(tune.legal), batch=SIZE, epochs=EPOCHS, models=reports,
                 chosen=winner['name'], threshold=.05, sha256=winner['sha256'])
    save(DEST / 'selection.json', (json.dumps(proof, indent=2)+'\n').encode())
    print('Frozen', winner['name'], winner['selected'], winner['sha256'])


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('folder', type=Path)
    run(ap.parse_args().folder)
