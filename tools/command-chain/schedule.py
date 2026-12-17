"""Deterministic opponent rotations used by training and the ledger check."""


import hashlib
import json
import subprocess


def field_manifest():
    """Copy the actual launcher registry and rules hash into this run's ledger."""
    data = subprocess.check_output(['node', '--import', 'tsx', 'tools/profiles/pool.ts'], text=True)
    pool = json.loads(data)
    if len(set(pool['profiles'])) != 5 or len(pool['profiles']) != 5:
        raise ValueError('Expected five distinct reference opponents')
    return pool


def profile_fixture(i, pool, seed):
    """Sample without replacement in blocks of ten, one seat each way.
    The permutation is independent of game results and worker count.
    """
    pairs = [(p, seat) for p in pool['profiles'] for seat in (0, 1)]
    block, j = divmod(i, len(pairs))
    def key(pair):
        p, seat = pair
        return hashlib.sha256(f'profiles/{seed}/{block}/{p}/{seat}'.encode()).digest()
    rival, seat = sorted(pairs, key=key)[j]
    return dict(rival=rival, rivalSeat=seat, matched=False)


def fixture(i, schedule, league, pool=None, seed=None):
    if pool:
        return profile_fixture(i, pool, seed)
    # Within each twelve-pass cycle of the mixed curriculum each starting
    # seat faces both fixed opponents. All boards appear in free self-play.
    block, board = divmod(i, len(schedule))
    phase = i + block
    if not league:
        return {}
    common = phase % 3 == 0 and schedule[board] == 'v3_district'
    flags = {'matched': common}
    rivals = {2: 'command-rules', 4: 'fair'}
    if common:
        rivals[3] = 'fair'
    if phase % 6 in rivals:
        flags.update(rival=rivals[phase % 6], rivalSeat=phase // 6 % 2)
    return flags
