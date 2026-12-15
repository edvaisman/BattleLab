# SPDX-License-Identifier: MIT
"""Export a portable, offline study archive without local paths or executables."""

from argparse import ArgumentParser
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo


def packets(path, compressed):
    raw = path.read_bytes()
    if compressed:
        raw = gzip.decompress(raw)
    # Include the relative clock and numeric experiment packets only. Full
    # engine logs include machine details and temporary filesystem paths.
    pattern = rb'\[t=[0-9:.]+\]\[f=[-0-9]+\] BL[CPXR] [A-Za-z0-9 ,.-]+'
    clean = b''.join(line + b'\n' for line in raw.splitlines() if re.fullmatch(pattern, line))
    if not clean:
        raise ValueError(f'No study packets in {path.name}')
    return gzip.compress(clean, mtime=0) if compressed else clean


def export():
    parser = ArgumentParser(description=__doc__)
    for flag, folder in [('court', 'court-matrix'), ('tracks', 'occupancy'), ('passage', 'passage'),
                         ('translation', 'translation'), ('pictures', 'shots')]:
        parser.add_argument('--' + flag, type=Path, default=Path('test-results') / folder)
    parser.add_argument('--reports', type=Path, default=Path('benchmarks/behavior'))
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    if not re.fullmatch('[0-9a-f]{40}', commit):
        raise ValueError('No source revision')
    hashes = {}

    def add(name, data):
        if name in hashes or not re.fullmatch(r'[A-Za-z0-9._/-]+', name) or '..' in name or name.startswith('/'):
            raise ValueError('Invalid archive member')
        item = ZipInfo(name, (2026, 12, 15, 0, 0, 0))
        item.external_attr = 0o100644 << 16
        item.compress_type = ZIP_STORED if name.endswith(('.gz', '.png')) else ZIP_DEFLATED
        archive.writestr(item, data)
        hashes[name] = hashlib.sha256(data).hexdigest()

    def copy(path, name):
        if not path.is_file() or path.is_symlink():
            raise ValueError(f'Expected a file for {name}')
        add(name, path.read_bytes())

    def rows(series):
        lines = (args.reports / (series + '.ndjson')).read_text().splitlines()
        head = json.loads(lines[0])
        summary = json.loads((args.reports / (series + '.json')).read_text())
        digest = hashlib.sha256(('\n'.join(lines) + '\n').encode()).hexdigest()
        if head != summary['meta'] or digest != summary['sha256']:
            raise ValueError(f'Invalid report hash for {series}')
        return [json.loads(line) for line in lines[1:]]

    with ZipFile(args.out, 'x') as archive:
        instructions = f"""BattleLab · Fortress comparison

Source https://github.com/edvaisman/BattleLab/tree/{commit}
Check out this revision and run pnpm install --frozen-lockfile from its root.
Extract this archive under test-results/records. On Linux verify the manifest with
(cd test-results/records && sha256sum --check --quiet SHA256SUMS).

Regenerate the summaries, check the raw observations and make the offline viewer.

  node --import tsx tools/behavior/report.ts --verify --out test-results/records/benchmarks/behavior
  node --import tsx tools/behavior/recheck.ts --dir test-results/records/court --out test-results/reviewed
  node --import tsx tools/behavior/review-records.ts --root test-results/records
  pnpm behavior:render --evidence test-results/records/benchmarks/behavior --tracks test-results/records/tracks --pictures test-results/records/pictures --queue test-results/records/passage --out test-results/rebuilt.html

The original game, the Recoil engine and its dependency tree are outside this data archive.
No native engine is needed for these checks. The native log extracts contain only study
packets with relative clocks. The raw trials are fictional experiments. Read the included
protocol, findings and attribution notices before interpreting the measurements.
"""
        add('README.txt', instructions.encode())
        for path in ['LICENSE', 'ATTRIBUTIONS.md', 'docs/architecture/v3-foundation-decision.md',
                     'docs/research/fortress/protocol.md', 'docs/research/fortress/follow-up.md',
                     'docs/research/fortress/README.md', 'benchmarks/behavior/README.md']:
            copy(Path(path), path)
        for path in sorted(args.reports.iterdir()):
            if path.suffix in ('.json', '.ndjson'):
                copy(path, 'benchmarks/behavior/' + path.name)
        # Raw recordings are addressed by the same IDs as the runner.
        copy(args.reports / 'court.ndjson', 'court/court.ndjson')
        for row in rows('court'):
            variant = ('mirror' if row['mirror'] else 'no-ward' if not row['protection']
                       else 'no-recall' if not row['interrupt'] else row['mode'])
            name = f"{row['engine']}-{row['seed']}-{variant}-{row['delay']}-{row['repeat']}"
            if not re.fullmatch('[A-Za-z0-9-]+', name):
                raise ValueError('Invalid trial ID')
            suffixes = ['.json.gz', '.native.gz'] if row['engine'] == 'recoil' else ['.json.gz']
            for suffix in suffixes:
                copy(args.court / 'frames' / (name + suffix), 'court/frames/' + name + suffix)
        for row in rows('occupancy'):
            if row['preset'] != 'siege_10k' or row['seed'] != 1000001:
                continue
            name = 'siege_10k-1000001-' + row['generals'] + '-' + row['front'] + ('-hold' if row['hold'] else '-normal')
            if not re.fullmatch('[a-z0-9_-]+', name):
                raise ValueError('Invalid observer ID')
            for suffix in ['.json', '.bin.gz']:
                copy(args.tracks / (name + suffix), 'tracks/' + name + suffix)
        for series in ['passage', 'front', 'refresh']:
            prefix = '' if series == 'passage' else series + '/'
            for row in rows(series):
                if not row['ok']:
                    continue
                name = f"{row['count']}-{row['face']}-{row['engine']}-{row['repeat']}"
                if not re.fullmatch('[a-z0-9-]+', name):
                    raise ValueError('Invalid exercise ID')
                stem = prefix + name
                copy(args.passage / (stem + '.bin.gz'), 'passage/' + stem + '.bin.gz')
                if row['engine'] == 'recoil':
                    f = stem + '.native.gz'
                    add('passage/' + f, packets(args.passage / f, True))
        for row in rows('crossings'):
            if row['engine'] == 'recoil':
                f = f"recoil-{int(row['count'])}.crossings.gz"
                add('passage/' + f, packets(args.passage / f, True))
        for series in ['scale', 'fixed']:
            for row in rows(series):
                if row['engine'] == 'recoil' and row['ok']:
                    prefix = 'native' if series == 'scale' else 'fixed'
                    f = f"{prefix}-{int(row['count'])}-{int(row['repeat'])}.log"
                    add('translation/' + f, packets(args.translation / f, False))
        for name in ['overview.png', 'gate.png', 'court.png']:
            copy(args.pictures / name, 'pictures/' + name)
        add('SHA256SUMS', ''.join(f'{value}  {name}\n' for name, value in sorted(hashes.items())).encode())
    with ZipFile(args.out) as archive:
        if set(archive.namelist()) != set(hashes):
            raise ValueError('Missing archive member')
        for name, expected in hashes.items():
            if hashlib.sha256(archive.read(name)).hexdigest() != expected:
                raise ValueError(f'Hash mismatch for {name}')
    print(args.out, len(hashes), 'files', args.out.stat().st_size, 'bytes', commit)


if __name__ == '__main__':
    export()
