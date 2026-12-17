"""Collect reproducible teacher labels on disjoint training worlds."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import gzip
import json
from pathlib import Path
import subprocess
from hashlib import sha256

SCHEDULE = ['neon_four_bells_standard', 'neon_salt_plain_standard', 'v3_court',
            'neon_lantern_relay', 'neon_long_orchard_clearing', 'neon_north_market_peer_40v40',
            'neon_league_games', 'neon_salt_plain_standard', 'v3_district',
            'neon_four_bells_standard', 'neon_salt_plain_standard', 'v3_bellstone']


def generate(out, workers, blocks):
    out.mkdir(exist_ok=True, parents=True)
    jobs = []
    for i in range(len(SCHEDULE)*blocks):
        board = SCHEDULE[i % len(SCHEDULE)]
        noise = [0, 0.12, 0.35][(i // len(SCHEDULE) + i) % 3]
        jobs.append(dict(id=board, seed=6000000+i, noise=noise))

    def run(worker, chunk):
        for job in chunk:
            path = out / f"{job['seed']}.json.gz"
            if path.exists():
                response = gzip.decompress(path.read_bytes())
            else:
                worker.stdin.write(json.dumps(job)+'\n')
                worker.stdin.flush()
                response = worker.stdout.readline().encode()
            if not response:
                raise RuntimeError(f"Game worker exited on {job}")
            data = json.loads(response)
            if (not all(data[k] == job[k] for k in job) or data['winner'] not in (0, 1, 2)
                    or data['tick'] < 20 or not data['general'] or not data['commander']):
                raise ValueError(f"Invalid demonstration {job}")
            if not path.exists():
                tmp = path.with_suffix('.partial')
                tmp.write_bytes(gzip.compress(response, compresslevel=3, mtime=0))
                tmp.replace(path)
            print(job['seed'], job['id'], data['tick'], flush=True)
    chunks = [[] for _ in range(workers)]
    costs = [0]*workers
    cost = {'v3_district': 23, 'v3_bellstone': 6, 'neon_league_games': 3}
    for job in sorted(jobs, key=lambda j:-cost.get(j['id'], 1)):
        k = costs.index(min(costs))
        costs[k] += cost.get(job['id'], 1)
        chunks[k].append(job)
    with ExitStack() as stack:
        runners = [stack.enter_context(subprocess.Popen(
            ['node', '--import', 'tsx', 'tools/command-chain/teach.ts'], text=True,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE)) for _ in range(workers)]
        pool = stack.enter_context(ThreadPoolExecutor(max_workers=workers))
        list(pool.map(run, runners, chunks))
    for job in jobs:
        data = gzip.decompress((out / f"{job['seed']}.json.gz").read_bytes())
        job['sha256'] = sha256(data).hexdigest()
    (out / 'index.json').write_text(json.dumps(jobs, indent=2)+'\n')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--blocks', type=int, default=20)
    p.add_argument('--workers', type=int, default=2)
    args = p.parse_args()
    if not (0 < args.workers <= 32 and 0 < args.blocks <= 1000):
        p.error('Invalid resource settings')
    generate(args.out, args.workers, args.blocks)
