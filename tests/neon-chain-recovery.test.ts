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
    expect(atT.portableReplayChecked).toBe(true);
    expect(atT.portableReplayMatch).toBe(true);
  });

  it('round-trips across a real player hold and release re-entry boundary on Ridge', () => {
    const runs = runRecoveryTriplet('v3_ridge', 17200000, 220, {
      label: 'ridge-hold-release-regression',
      horizonTicks: 120,
      playerHold: { unitIndex: 0, holdAt: 60, releaseAt: 160 },
    });
    expect(runs).toHaveLength(3);
    for (const r of runs) {
      expect(r.typedArraysSurvived).toBe(true);
      expect(r.digestMatch).toBe(true);
      expect(r.ownershipMatch).toBe(true);
    }
  });

  it('audits compatibleCommand mutations, catching real false acceptances and separating history-only blind spots', () => {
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
    expect(byName.get('conflicting-player-lock-with-active-roster-and-issuer')?.classification).toBe(
      'false-acceptance',
    );

    // History-dependent facts cannot be falsified from a single snapshot alone
    expect(byName.get('false-handoff-source-history-only')?.classification).toBe(
      'history-dependent-accept',
    );
  });
});
