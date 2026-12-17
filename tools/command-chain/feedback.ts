import type { ArmyId } from '@battlelab/scenario-schema';

/** Reward bookkeeping is private to the offline learner. Each decision on a
 * stream closes the previous interval at the last scored world before the
 * decision. Skipped reviews and slots with a single legal action extend the
 * current interval. No command earns points scored before its first action. */
export class TeamCredit {
  private open = new Map<number, { start: number; action: { reward: number } }>();
  private past = 0;
  private closed = false;
  constructor(
    private side: ArmyId,
    private mode: 'decision' | 'interval',
  ) {}
  private add(row: { start: number; action: { reward: number } }, value: number) {
    row.action.reward += (this.side === 0 ? 1 : -1) * (value - row.start);
  }
  choose(slot: number, action: { reward: number }, before: number) {
    if (this.closed || !Number.isFinite(before) || action.reward !== 0)
      throw Error('Invalid credit interval');
    const previous = this.open.get(slot);
    if (this.mode === 'decision' && previous) this.add(previous, before);
    this.open.set(slot, { start: this.mode === 'decision' ? before : this.past, action });
  }
  score(tick: number, current: number, winner: number) {
    if (this.closed || !Number.isFinite(current)) throw Error('Invalid result');
    this.closed = winner >= 0;
    if (this.closed && ![0, 1, 2].includes(winner)) throw Error('Unknown game outcome');
    if (!this.closed && (this.mode === 'decision' || tick % 20 !== 0)) return;
    const prize = winner === 0 ? 1 : winner === 1 ? -1 : 0;
    for (const row of this.open.values()) {
      // Preserve the arithmetic of the first two experiments for reproducibility.
      row.action.reward += (this.side === 0 ? 1 : -1) * (current - row.start + prize);
      row.start = current;
    }
    this.past = current;
  }
}
