"""Freeze the selected estimator, then assess it on old menus and test both readers."""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import subprocess

import torch

from field_archive import save
from field_compare import seal
from field_credit import encode
from field_verify import get, require
from .model import average, batch, pair_loss, restore, stable, utility
from .source import DEST, load
from .train import EXPERIMENTS, SIZE, checked, select

LOCK = DEST / 'checkpoint.json'


def decisions(values, legal, original, minimum):
    best, index = values.masked_fill(~legal, -torch.inf).max(1)
    delta = best - values.gather(1, original[:, None]).flatten()
    return torch.where((delta > 0) & (delta >= minimum), index, original)


def assess(data, pred, minimum):
    """Utility gain, score gain and correct rankings all weight menus equally."""
    legal = data.legal
    y = utility(data.labels).double()
    v = utility(pred).double()
    original = data.original
    chosen = decisions(v, legal, original, minimum)
    i = torch.arange(len(chosen))
    score = data.labels[i, chosen, 0].double()
    baseline = data.labels[i, original, 0].double()
    gain = score-baseline
    benefit = y[i, chosen] - y[i, original]
    truth = (y[:, :, None]-y[:, None, :]).sign()
    rank = (v[:, :, None]-v[:, None, :]).sign()
    use = legal[:, :, None] & legal[:, None, :] & (truth != 0)
    valid = use.flatten(1).any(-1)
    concordant = ((truth*rank+1)*.5).flatten(1)
    agreement = average(concordant[valid], use.flatten(1)[valid])
    return dict(menus=len(score), informative=int(valid.sum()),
                pairMSE=float(pair_loss(v-y, legal)),
                scoreMSE=float(average((pred[..., 0]-data.labels[..., 0]).double().square(), legal).mean()),
                pairAgreement=float(agreement.mean()) if valid.any() else None,
                originalPoints=float(baseline.sum()), pickedPoints=float(score.sum()),
                changed=int((chosen != original).sum()), helped=int((gain > 0).sum()),
                hurt=int((gain < 0).sum()), same=int((gain == 0).sum()),
                utilityGain=float(benefit.mean()), improved=int((benefit > 0).sum()),
                worsened=int((benefit < 0).sum()))


def infer(model, data):
    with torch.inference_mode():
        return torch.cat([model(data.rows(i)) for i in torch.arange(len(data.legal)).split(SIZE)])


def freeze(folder, selection):
    pick = select(selection['models'])
    require(pick['name'] == selection['chosen'] and selection['threshold'] == .05
            and pick['sha256'] == selection['sha256'], 'Selection changed')
    meta, raw = checked(folder, pick['name'])
    require(meta == pick, 'Changed model')
    parts = []
    for offset in range(0, len(raw), 320000):
        block = raw[offset:offset+320000]
        blob = bytearray(gzip.compress(block, mtime=0))
        blob[9] = 255
        name = f"selected-{len(parts)+1}.gz"
        save(DEST / name, bytes(blob))
        parts.append(dict(file=name, count=len(block), sha256=sha256(block).hexdigest()))
    seal(LOCK, dict(name=pick['name'], width=pick['width'], sha256=pick['sha256'],
                    threshold=.05, dtype='float32-le', parts=parts))


def unpack():
    lock = get(LOCK)
    selection = get(DEST / 'selection.json')
    pick = select(selection['models'])
    require(lock['name'] == selection['chosen'] == pick['name'] and
            lock['threshold'] == selection['threshold'] == .05 and lock['dtype'] == 'float32-le'
            and lock['width'] == pick['width'] == EXPERIMENTS[pick['name']], 'Wrong model')
    out = []
    for i, block in enumerate(lock['parts']):
        require(block['file'] == f'selected-{i+1}.gz', 'Unexpected shard')
        data = gzip.decompress((DEST / block['file']).read_bytes())
        require(block['count'] == len(data) and sha256(data).hexdigest() == block['sha256'], 'Bad shard')
        out.append(data)
    raw = b''.join(out)
    require(sha256(raw).hexdigest() == lock['sha256'] == pick['sha256'] == selection['sha256']
            and len(raw) == pick['parameters']*4, 'Checkpoint mismatch')
    return lock, raw


def parity(path, examples, pred, data, lock):
    lines = ''.join(encode([x, original])+'\n' for x, _, original, _ in examples)
    args = ['node', '--import', 'tsx', 'tools/command-chain/forecast/parity.ts',
            str(lock['width']), str(path), lock['sha256']]
    proc = subprocess.run(args, input=lines, stdout=subprocess.PIPE, text=True, check=True)
    responses = [json.loads(line) for line in proc.stdout.splitlines()]
    require(len(responses) == len(examples), 'Missing TypeScript forecasts')
    error, pairs, flipped, max_pair_gap = 0., 0, 0, 0.
    expected = decisions(utility(pred), data.legal, data.original, .05)
    for i, (raw, meta) in enumerate(responses):
        k = len(examples[i][1])
        values = torch.tensor(raw, dtype=torch.float64)
        python = pred[i, :k].double()
        error = max(error, (values-python).abs().max().item())
        a, b = utility(python), utility(values)
        require(meta['index'] == expected[i].item(), 'Different decision at fixed threshold')
        require(meta['best'] == int(b.argmax()), 'Wrong ranking in exported reader')
        for u in range(k):
            for v in range(u):
                pairs += 1
                aa, bb = float(a[u]-a[v]), float(b[u]-b[v])
                if (aa > 0)-(aa < 0) != (bb > 0)-(bb < 0):
                    flipped += 1
                    max_pair_gap = max(max_pair_gap, abs(aa), abs(bb))
    require(error <= 2e-5 and max_pair_gap <= 2e-5, 'Forecast export changed ranks')
    return dict(menus=len(examples), pairs=pairs, maxAbsolute=error, pairFlips=flipped,
                maxFlipGap=max_pair_gap, fixedThresholdDisagreements=0, reversedRows=len(examples))


def run(folder, archive=False):
    stable()
    selection = get(DEST / 'selection.json')
    if archive:
        freeze(folder, selection)
    lock, raw = unpack()
    path = folder / 'selected.f32'
    save(path, raw)
    examples = load()
    data = {name: batch(examples[name]) for name in examples}
    train = data['fit']
    mean = torch.stack([average(train.labels[..., j], train.legal).mean() for j in range(3)])
    results = {}
    audit = {}
    for name, dataset in data.items():
        if name == 'fit':
            continue
        group = {'mean': assess(dataset, mean.expand_as(dataset.labels), .05)}
        for model in selection['models']:
            key = model['name']
            if not archive and key != lock['name']:
                continue
            if key == lock['name']:
                checkpoint = raw
            else:
                record, checkpoint = checked(folder, key)
                require(record == model, 'Other checkpoint changed')
            trained = restore(model['width'], checkpoint)
            pred = infer(trained, dataset.independent() if key == 'no-prior' else dataset)
            group[key] = assess(dataset, pred, .05)
            if key == lock['name']:
                group['zero'] = assess(dataset, pred, 0.)
                group['high'] = assess(dataset, pred, .15)
                audit[name] = parity(path, examples[name], pred, dataset, lock)
                print(name, key, group[key], audit[name], flush=True)
        results[name] = group
    if archive:
        seal(DEST / 'scores.json', results)
        seal(DEST / 'parity.json', audit)
    stored = get(DEST / 'scores.json')
    for name, group in results.items():
        require(all(stored[name][k] == v for k, v in group.items()), 'Retrospective score changed')
    require(audit == get(DEST / 'parity.json'), 'Inference parity changed')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('folder', type=Path)
    ap.add_argument('--archive', action='store_true')
    args = ap.parse_args()
    run(args.folder, args.archive)
