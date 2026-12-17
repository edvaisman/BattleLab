"""Deterministic opponent rotations used by training and the ledger check."""


def fixture(i, schedule, league):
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
