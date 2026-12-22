"""Assess the frozen estimator independently of fresh games and validate its JS reader."""
from argparse import ArgumentParser
import json
from pathlib import Path
import subprocess

import torch

from field_archive import save
from field_credit import encode
from field_verify import get, require
from forecast.score import decisions
from .model import THRESHOLD, average, batch, pair_loss, stable, utility
from .source import load
from .train import FIT, output, released_selection, verify


def metrics(data, pred):
    mask = data.legal
    truth, values = utility(data.labels.double()), utility(pred.double())
    candidate = decisions(values, mask, data.original, THRESHOLD)
    i = torch.arange(len(mask))
    delta = truth[i, candidate] - truth[i, data.original]
    forecast = values[i, candidate] - values[i, data.original]
    difference = truth[:, :, None] - truth[:, None, :]
    predicted = values[:, :, None] - values[:, None, :]
    strong = mask[:, :, None] & mask[:, None, :] & (difference.abs() > 1e-7)
    use = strong.flatten(1).any(-1)
    agreement = ((difference.sign()*predicted.sign()+1.)*.5).flatten(1)
    concordant = average(agreement[use], strong.flatten(1)[use]) if use.any() else None
    fields = ['control', 'strength', 'occupancy', 'earlyResult']
    by_field = {str(t): {field: float(average((pred[..., j+k]-data.labels[..., j+k]).double().square(),
                                             mask).mean()) for j, field in enumerate(fields)}
                for t, k in [(5, 0), (30, 4)]}
    return dict(menus=len(mask), forecasts=int(mask.sum()), informative=int(use.sum()),
                meanPairError=float(pair_loss(values-truth, mask)),
                pairAgreement=float(concordant.mean()) if concordant is not None else None,
                changed=int((candidate != data.original).sum()),
                meanGain=float(delta.mean()), meanExpected=float(forecast.mean()),
                helped=int((delta > 1e-7).sum()), hurt=int((delta < -1e-7).sum()),
                same=int((delta.abs() <= 1e-7).sum()), physicalMSE=by_field)


def parity(blob, info, examples, data, pred):
    request = ''.join(encode([e.features, e.normal])+'\n' for e in examples)
    args = ['node', '--import', 'tsx', 'tools/command-chain/missions/parity.ts',
            str(info['width']), str(blob), info['sha256']]
    res = subprocess.run(args, input=request, stdout=subprocess.PIPE, text=True, check=True)
    rows = [json.loads(s) for s in res.stdout.splitlines()]
    require(len(rows) == len(examples), 'Missing TypeScript decisions')
    expected = decisions(utility(pred.double()), data.legal, data.original, THRESHOLD)
    error = gap = 0.
    pairs = flips = 0
    for i, (raw, choice) in enumerate(rows):
        n = len(examples[i].names)
        js = torch.tensor(raw, dtype=torch.float64)
        py = pred[i, :n].double()
        require(js.shape == py.shape and torch.isfinite(js).all(), 'Invalid outputs')
        error = max(error, (js-py).abs().max().item())
        a, b = utility(py), utility(js)
        require(int(expected[i]) == choice['index'] and int(b.argmax()) == choice['best'],
                'Different intervention')
        for j in range(n):
            for k in range(j):
                pairs += 1
                x, y = float(a[j]-a[k]), float(b[j]-b[k])
                if (x > 0)-(x < 0) != (y > 0)-(y < 0):
                    flips += 1
                    gap = max(abs(x), abs(y), gap)
    require(max(error, gap) <= 2e-5, 'Export drift')
    return dict(menus=len(rows), pairs=pairs, flips=flips, maxAbs=error,
                maxGap=gap, thresholdFlips=0, memberReversals=len(rows), menuReversals=len(rows))


def audit(folder, writing):
    stable()
    chosen, raw, model = released_selection()
    blob = folder / 'selected.f32'
    save(blob, raw)
    rows = load()
    train = batch(rows['fit'])
    mean = torch.stack([average(train.labels[..., j], train.legal).mean() for j in range(8)])
    parity_rows, report = {}, {}
    for split in ('tune', 'check'):
        examples = rows[split]
        data = batch(examples)
        result = {'flat': metrics(data, mean.expand_as(data.labels))}
        for item in get(FIT / 'selection.json')['runs']:
            if not writing and item != chosen:
                continue
            name = item['name']
            net = model if item == chosen else verify(item, (folder / (name+'.f32')).read_bytes())
            pred = output(net, data)
            result[name] = metrics(data, pred)
            if item == chosen:
                parity_rows[split] = parity(blob, item, examples, data, pred)
                print(split, name, result[name], parity_rows[split], flush=True)
        report[split] = result
    if writing:
        save(FIT / 'scores.json', (json.dumps(report, indent=2)+'\n').encode())
        save(FIT / 'parity.json', (json.dumps(parity_rows, indent=2)+'\n').encode())
    stored = get(FIT / 'scores.json')
    require(all(v == stored[s][k] for s, scores in report.items() for k, v in scores.items())
            and parity_rows == get(FIT / 'parity.json'), 'Validation drift')


if __name__ == '__main__':
    ap = ArgumentParser(description=__doc__)
    ap.add_argument('folder', type=Path)
    ap.add_argument('--archive', action='store_true')
    args = ap.parse_args()
    audit(args.folder, args.archive)
