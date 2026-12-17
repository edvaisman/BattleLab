"""Export a small JSON model before evaluation. No trainer dependency."""
import argparse
import hashlib
import json
from pathlib import Path


def frozen(source):
    model = json.loads(source.read_text())
    if model.get('version') != 1:
        raise ValueError('Expected a v1 actor checkpoint')
    for name, weights in model['layers'].items():
        model['layers'][name] = [round(x, 6) for x in weights]
    return json.dumps(model, separators=(',', ':'), allow_nan=False).encode()


def freeze(source, target):
    data = frozen(source)
    target.write_bytes(data)
    print(target, len(data), 'bytes', hashlib.sha256(data).hexdigest())


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('target', type=Path)
    args = p.parse_args()
    freeze(args.source, args.target)
