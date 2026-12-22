"""Reproduce Neon's exact whole-game evidence and isolate which level matters."""
from argparse import ArgumentParser
from collections import Counter
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from queue import Queue
from subprocess import Popen, PIPE
from threading import Event
from time import monotonic

BASE = Path('benchmarks/v3/titan-trial')
SRC = BASE/'source'


def load(name):
    return json.loads((SRC / (name+'-reported.json')).read_bytes())


def schedule(stage):
    if stage == 'replay':
        for row in load('titan'):
            yield dict(id=row['board'], seed=row['seed'], seat=row['titanSeat'],
                       opponent=row['opponent'], team='titan'), row
        for row in load('released'):
            yield dict(id=row['map'], seed=row['seed'], seat=row['seat'],
                       opponent=row['opponent'], team='released'), row
    elif stage == 'wave2':
        for row in load('wave2'):
            yield dict(id=row['board'], seed=row['seed'], seat=row['titanSeat'],
                       opponent=row['opponent'], team='titan', wave=2), row
    elif stage == 'levels':
        for row in load('titan'):
            if row['opponent'] == 'neural-v2':
                for team in ['general', 'commander', 'released', 'routed', 'mirror']:
                    if row['titanSeat'] and team in ('released','routed','mirror'):
                        continue  # Symmetric controllers only need one world. Score both seats from it.
                    yield dict(id=row['board'], seed=row['seed'], seat=row['titanSeat'],
                               opponent='neural-v2', team=team), None
    elif stage in ('fresh', 'probe'):
        for i, field in enumerate(('v3_contested_ridge','v4_wooded_valley','v4_open_steppe','v3_mixed_crossing')):
            for j in range(32 if stage == 'fresh' else 1):
                setup = dict(id=field, seed=(38_000_000 if stage == 'fresh' else 19_976_000)+1000*i+j,
                             opponent='neural-v2', study=True)
                yield dict(**setup, seat=0, team='released'), None
                if j < 2:
                    yield dict(**setup, seat=0, team='routed'), None
                for seat in (0,1):
                    for wave in ({}, dict(wave=2)):
                        for team in ('general', 'commander','titan'):
                            yield dict(**setup, seat=seat, team=team, **wave), None
    else:
        raise ValueError('Unknown stage')


def check(job, row, expected):
    if (any(row[key] != value for key, value in job.items()) or row['field'] != 'profiles-v8' or
        row['winner'] not in [0, 1, 2] or not row['reason'] or row['ticks'] < 20 or
        len(row['digest']) != 16 or not all(c['reviews'] > 0 for c in row['counts'])):
        raise ValueError('Incomplete game')
    if job.get('study'):
        if len(row.get('follow', [])) != 2:
            raise ValueError('Missing order history')
        for a,b in zip(row['counts'],row['follow']):
            if (sum(a['tactics'].values()) != sum(b['menus'].values()) or
                    a['tactics'].get('continue', 0) != sum(b['continued'].values()) or
                    b['longest'] > a['reviews']):
                raise ValueError('Inconsistent commander choices')
    if expected is None:
        return []
    match = {k: expected[k] for k in ('winner', 'reason')}
    if job['team'] == 'titan':
        match.update(ticks=expected['ticks'], control=expected['control'], casualties=expected['casualties'])
    else:
        match.update(ticks=expected['finishTick'],control=expected['controlTicks'],digest=expected['digest'])
    differences = [k for k, v in match.items() if row[k] != v]
    if job['team'] == 'released':
        for k, name in [('plans','directives'),('tactics','tactics')]:
            if row['counts'][job['seat']][k] != expected[name]:
                differences.append(k)
    return differences


def collect(stage, folder, workers):
    schedule_rows = list(schedule(stage))
    queue, stop = Queue(), Event()
    folder.mkdir(exist_ok=True,parents=True)
    for i, (job, expected) in enumerate(schedule_rows):
        path = folder / f'{i:03d}.json'
        if path.exists():
            check(job, json.loads(path.read_bytes()), expected)
        else:
            queue.put((path, job, expected))
    size = queue.qsize()
    if not size:
        return
    for _ in range(workers):
        queue.put(None)
    start = monotonic()

    def work():
        with Popen(['node','--import','tsx','tools/titan-trial/worker.ts'],
                   stdin=PIPE,stdout=PIPE,text=True) as p:
            try:
                while not stop.is_set():
                    item=queue.get()
                    if item is None:
                        break
                    path, job, expected = item
                    p.stdin.write(json.dumps(job)+'\n')
                    p.stdin.flush()
                    row=json.loads(p.stdout.readline())
                    changes=check(job,row,expected)
                    temp=path.with_suffix('.pending')
                    temp.write_text(json.dumps(row,separators=(',',':'))+'\n')
                    temp.replace(path)
                    print(stage,path.name,job['team'],job['id'],row['ticks'],changes,
                          f'{monotonic()-start:.1f}s',flush=True)
            except BaseException:
                stop.set()
                raise
            finally:
                p.stdin.close()
            if p.wait():
                raise ValueError('Worker failed')

    with ThreadPoolExecutor(workers) as pool:
        tasks=[pool.submit(work) for _ in range(workers)]
        for task in tasks:
            task.result()


def read(stage, folder):
    rows=[]
    for i,(job,expected) in enumerate(schedule(stage)):
        row=json.loads((folder / f'{i:03d}.json').read_bytes())
        changes=check(job,row,expected)
        if changes:
            raise ValueError(f'Different replay {i} on {changes}')
        rows.append(row)
    if stage in ('levels','fresh','probe'):
        for row in rows:
            if row['team'] == 'routed':
                base=next(x for x in rows if x['team']=='released' and x['id']==row['id'] and x['seed']==row['seed'])
                if {**base,'team':'routed'} != row:
                    raise ValueError('Offline router altered the game')
    print(stage, len(rows), Counter((r['team'], r['winner']==r['seat'])for r in rows))
    return rows


def archive(stage,results):
    if stage=='fresh' and len(results)!=1672:
        raise ValueError('Unexpected number of fresh games')
    chunk=418 if stage=='fresh' else len(results)
    for start in range(0,len(results),chunk):
        text=''.join(json.dumps(row,separators=(',',':'))+'\n' for row in results[start:start+chunk])
        out=BASE/(stage+'.jsonl')
        data=text.encode()
        if stage=='fresh':
            out=BASE/f'fresh-{1+start//chunk}.jsonl.gz'
            encoded=bytearray(gzip.compress(data,compresslevel=9,mtime=0))
            encoded[9]=255
            if gzip.decompress(encoded)!=data:
                raise ValueError('Archive failed round-trip')
            data=bytes(encoded)
        if out.exists() and out.read_bytes()!=data:
            raise ValueError('Refusing to replace different published games')
        out.write_bytes(data)


if __name__ == '__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('stage', choices=['replay','levels','wave2','fresh'])
    parser.add_argument('folder', type=Path)
    parser.add_argument('--workers',type=int,default=1)
    args=parser.parse_args()
    if not 0 < args.workers <= 16:
        parser.error('Use one to sixteen workers')
    root=args.folder/args.stage
    collect(args.stage,root,args.workers)
    results=read(args.stage,root)
    archive(args.stage,results)
