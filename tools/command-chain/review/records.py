"""Reconstruct a portable study folder from checked-in experiment files."""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import sys

if __package__:
    from .evidence import ROOT, evidence
else:
    from evidence import ROOT, evidence


BASE = ROOT/'benchmarks/v3/chain/freeze'
INDEX = 'evidence.json'


def allowed(key):
    if not re.fullmatch(r'[a-z0-9_-]+(?:/[a-z0-9_-]+)*\.jsonl?', key):
        raise ValueError('Unexpected experiment path')


def content(path):
    if path.is_file():
        return path.read_bytes()
    return gzip.decompress(Path(str(path)+'.gz').read_bytes())


def install(folder):
    """Add new records without replacing any existing frozen data."""
    records = evidence(folder)
    index = {}
    pending = []
    for key, raw in sorted(records.items()):
        allowed(key)
        index[key] = sha256(raw).hexdigest()
        dest = BASE/key
        packed = Path(str(dest)+'.gz')
        if dest.is_file() or packed.is_file():
            if content(dest) != raw:
                raise ValueError('Existing evidence differs at '+key)
            continue
        if key.endswith('.jsonl') or len(raw) > 300000:
            dest = packed
            raw = gzip.compress(raw, 9, mtime=0)
        pending.append((dest,raw))
    catalog = (json.dumps(index,indent=2,sort_keys=True)+'\n').encode()
    if (BASE/INDEX).exists():
        if (BASE/INDEX).read_bytes() != catalog:
            raise ValueError('Existing catalog differs')
    else:
        pending.append((BASE/INDEX,catalog))
    for path,data in pending:
        path.parent.mkdir(parents=True,exist_ok=True)
        with path.open('xb') as f:
            f.write(data)
    return len(records)


def restore(folder):
    catalog = json.loads((BASE/INDEX).read_bytes())
    if folder.exists() and any(folder.iterdir()):
        raise ValueError('Choose an empty folder')
    docs = {}
    for key, code in catalog.items():
        allowed(key)
        data = content(BASE/key)
        if sha256(data).hexdigest() != code:
            raise ValueError('Corrupt record '+key)
        docs[key] = data
    for name,data in docs.items():
        path = folder/name
        path.parent.mkdir(parents=True,exist_ok=True)
        with path.open('xb') as f:
            f.write(data)
    if docs != evidence(folder):
        raise ValueError('Unexpected contents')
    return len(docs)


if __name__ == '__main__':
    if not __debug__:
        sys.exit('Keep assertions enabled')
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('folder',type=Path)
    p.add_argument('--install',action='store_true', help='Add verified records to the checkout')
    args = p.parse_args()
    print((install if args.install else restore)(args.folder), 'records')
