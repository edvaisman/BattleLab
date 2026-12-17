import { setImmediate as yieldToRunner } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import {
  KNOWN_CONTROL_BOARD,
  KNOWN_CONTROL_SEED,
  runRecoveryTriplet,
  runValidatorMutationBattery,
} from '../tools/neon-chain-recovery/study.js';

describe('neon-chain-recovery snapshot round-trip and validator audit', () => {
  it('round-trips structuredClone snapshots at T-1, T, T+1 on Salt Plain 16920000 and matches portable replay', () => {
    const runs = runRecoveryTriplet(KNOWN_CONTROL_BOARD, KNOWN_CONTROL_SEED, 1020, {
      label: 'salt-plain-16920000-regression',
      horizonTicks: 140,
      checkPortableReplay: true,
    });
    expect(runs).toHaveLength(3);
    for (const r of runs) {
      expect(r.typedArraysSurvived).toBe(true);
      expect(r.digestMatch).toBe(true);
      expect(r.ownershipMatch).toBe(true);
      expect(r.legsMatch).toBe(true);
      expect(r.movementMatch).toBe(true);
      expect(r.finalScoreMatch).toBe(true);
    }
    const atT = runs.find((r) => r.offset === 0)!;
    expect(atT.reviewsCompared).toBeGreaterThan(0);
    expect(atT.ownerChanges).toEqual(runs[0].ownerChanges);
    expect(atT.transfersAtTarget).toEqual(runs[2].transfersAtTarget);
    expect(atT.portableReplayChecked).toBe(true);
    expect(atT.portableReplayMatch).toBe(true);
  });

  it.each([-1, 0, 1] as const)('round-trips Ridge at hold and release re-entry offset %i', async (offset) => {
    await yieldToRunner();
    const runs = runRecoveryTriplet('v3_ridge', 17200000, 220, {
      label: 'ridge-hold-release-regression',
      offsets: [offset],
      horizonTicks: 120,
      playerHold: { unitIndex: 0, holdAt: 60, releaseAt: 160 },
    });
    expect(runs).toHaveLength(1);
    for (const r of runs) {
      expect(r.typedArraysSurvived).toBe(true);
      expect(r.digestMatch).toBe(true);
      expect(r.ownershipMatch).toBe(true);
      expect(r.captureTick).toBe(220 + offset);
    }
    await yieldToRunner();
  });

  it('audits compatibleCommand mutations, catching real false acceptances and using the current directive and roster', () => {
    const mutations = runValidatorMutationBattery(KNOWN_CONTROL_BOARD, KNOWN_CONTROL_SEED, 1020);
    const byName = new Map(mutations.map((m) => [m.name, m]));

    // Unmodified control must never be falsely rejected
    expect(byName.get('unmodified-control')?.classification).toBe('expected-accept');

    // Single-snapshot corruptions that compatibleCommand properly rejects
    expect(byName.get('cross-side-partner')?.classification).toBe('expected-reject');
    expect(byName.get('cross-side-roster-claim')?.classification).toBe('expected-reject');
    expect(byName.get('invalid-sector-issuer-slot')?.classification).toBe('expected-reject');
    expect(byName.get('impossible-reserve-timestamp-zero')?.classification).toBe('expected-reject');
    expect(byName.get('impossible-reserve-timestamp-at-review')?.classification).toBe('expected-reject');
    expect(byName.get('missing-commander')?.classification).toBe('expected-reject');
    expect(byName.get('duplicate-roster-member')?.classification).toBe('expected-reject');
    expect(byName.get('duplicate-transfer-unit')?.classification).toBe('expected-reject');
    expect(byName.get('false-handoff-source-self')?.classification).toBe('expected-reject');

    // Real single-snapshot false acceptances discovered in checkpoint.ts
    expect(byName.get('self-partnership')?.classification).toBe('false-acceptance');
    expect(byName.get('conflicting-player-lock-at-review')?.classification).toBe('false-acceptance');

    // The actual review is in the snapshot. Both contradictions are visible.
    expect(byName.get('transfer-during-continue')?.classification).toBe('false-acceptance');
    expect(byName.get('other-sector-issuer-claim')?.classification).toBe('false-acceptance');
  });
});
