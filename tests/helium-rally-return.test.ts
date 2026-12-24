import { describe, expect, it } from 'vitest';
import {
  MAX_TRACE_POINTS,
  buildBoardSetup,
  runCheckpointControl,
  runRallyAudit,
  runRoutineSuite,
} from '../tools/neon-rally-return/index.js';

describe('Headless rally-return lifecycle audit (#96)', () => {
  it('traces natural breaks through recovery, regrouping, eligibility, assignment, and sustained contribution with strict member conservation', () => {
    const salt = buildBoardSetup('neon_salt_plain_standard', 'authored');
    const saltReport = runRallyAudit(salt, {
      boardId: 'neon_salt_plain_standard',
      mode: 'authored',
    });

    expect(saltReport.denominators.totalBreakCycles).toBeGreaterThan(0);
    expect(saltReport.denominators.permittedRecoveryCycles).toBeGreaterThan(0);
    expect(saltReport.denominators.regroupedCycles).toBeGreaterThan(0);
    expect(saltReport.denominators.commandEligibleCycles).toBeGreaterThan(0);
    expect(saltReport.denominators.acceptedAssignmentCycles).toBeGreaterThan(0);
    expect(saltReport.denominators.sustainedContributionCycles).toBeGreaterThan(0);

    // Unique member counts are tracked separately from repeated break/return cycles
    expect(saltReport.denominators.uniqueBrokenMembers).toBeGreaterThan(0);
    expect(saltReport.denominators.uniqueReturnedMembers).toBeGreaterThan(0);
    expect(saltReport.denominators.uniqueBrokenMembers).toBeLessThanOrEqual(saltReport.agents);

    // Zero resurrections and strict accounting agreement
    expect(saltReport.totalResurrectedIds).toBe(0);
    expect(saltReport.memberAccountingEnd.every((a) => a.conservationOk)).toBe(true);
    expect(saltReport.rallyCountsMatchObserved).toBe(true);

    // Bounded traces and explicit windows/right-censored reporting
    for (const c of saltReport.cycles) {
      expect(c.trace.length).toBeLessThanOrEqual(MAX_TRACE_POINTS);
      if (c.rejoinedAt >= 0) {
        expect(c.allRejoinMembersFromBreak).toBe(true);
        expect(c.tokensIncreasedDuringRecovery).toBe(false);
        expect(c.commandEligibility?.queueEligibleAfterRejoin).toBe(true);
      }
    }
    expect(saltReport.windows.matchTicks).toBe(saltReport.tick);
    expect(saltReport.windows.sustainedContributionTicks).toBeGreaterThan(0);
    expect(Array.isArray(saltReport.windows.rightCensoredTailTicks)).toBe(true);
  });

  it('verifies official player queue rejects orders during recovery and accepts & locks after rejoin on v3_bellstone', () => {
    const setup = buildBoardSetup('v3_bellstone', 'authored');
    const report = runRallyAudit(setup, {
      boardId: 'v3_bellstone',
      mode: 'authored',
      playerIntervention: {
        mode: 'first-rejoin',
        verifyRecoveryRejection: true,
      },
    });

    expect(report.playerIntervention).not.toBeNull();
    expect(report.playerIntervention!.recoveryRejectionObserved).toBe(true);
    expect(report.playerIntervention!.accepted).toBe(true);
    expect(report.playerIntervention!.rosterId).toBeTruthy();
    expect(report.playerIntervention!.lockedAfter).toBeTruthy();
    expect(report.denominators.playerControlledCycles).toBeGreaterThanOrEqual(1);
    expect(report.totalResurrectedIds).toBe(0);
    expect(report.rallyCountsMatchObserved).toBe(true);
  });

  it('matches uninterrupted control bit-for-bit when resumed from a mid-recovery checkpoint', () => {
    const setup = buildBoardSetup('neon_salt_plain_standard', 'authored');
    const cmp = runCheckpointControl(setup, {
      boardId: 'neon_salt_plain_standard',
      mode: 'authored',
      captureCheckpointAt: 'first-active-recovery',
    });

    expect(cmp.captured).toBe(true);
    expect(cmp.checkpointTick).not.toBeNull();
    expect(cmp.digestMatch).toBe(true);
    expect(cmp.winnerMatch).toBe(true);
    expect(cmp.tickMatch).toBe(true);
    expect(cmp.rallyCountsMatch).toBe(true);
    expect(cmp.postCheckpointCyclesMatch).toBe(true);
    expect(cmp.anomalies).toEqual([]);
    expect(cmp.resumed?.resumedFromTick).toBe(cmp.checkpointTick);
    expect(cmp.resumed!.denominators.resumedMatchCycles).toBeGreaterThanOrEqual(1);
  });

  it('audits a second map and elimination rule (neon_stonebridge_fair_bridge deathmatch)', () => {
    const setup = buildBoardSetup('neon_stonebridge_fair_bridge', 'deathmatch');
    const report = runRallyAudit(setup, {
      boardId: 'neon_stonebridge_fair_bridge',
      mode: 'deathmatch',
    });

    expect(report.missionRule.kind).toBe('deathmatch');
    expect(report.denominators.totalBreakCycles).toBeGreaterThan(0);
    expect(report.denominators.commandEligibleCycles).toBeGreaterThan(0);
    expect(report.denominators.permanentExitCycles).toBeGreaterThan(0);
    expect(report.totalResurrectedIds).toBe(0);
    expect(report.rallyCountsMatchObserved).toBe(true);
    expect(report.smallestRerun).toContain('--board neon_stonebridge_fair_bridge');
    expect(report.smallestRerun).toContain('--mode deathmatch');
  });

  it('independently catches reversible observation defects without changing simulation state', () => {
    const setup = buildBoardSetup('neon_salt_plain_standard', 'authored');
    const clean = runRallyAudit(setup, {
      boardId: 'neon_salt_plain_standard',
      mode: 'authored',
    });

    const phantom = runRallyAudit(setup, {
      boardId: 'neon_salt_plain_standard',
      mode: 'authored',
      defect: { kind: 'phantom_status_flip' },
    });
    expect(phantom.digest).toBe(clean.digest);
    expect(phantom.anomalies.some((a) => a.kind === 'phantom_return' && a.signals.defectInjected === true)).toBe(true);
    expect(clean.anomalies.some((a) => a.kind === 'phantom_return')).toBe(false);

    const borderTrap = runRallyAudit(setup, {
      boardId: 'neon_salt_plain_standard',
      mode: 'authored',
      defect: { kind: 'border_stall_trap' },
    });
    expect(borderTrap.digest).toBe(clean.digest);
    expect(
      borderTrap.anomalies.some((a) => a.kind === 'trapped_near_border' && a.signals.defectInjected === true),
    ).toBe(true);
    expect(clean.anomalies.some((a) => a.kind === 'trapped_near_border')).toBe(false);

    const badDest = runRallyAudit(setup, {
      boardId: 'neon_salt_plain_standard',
      mode: 'authored',
      defect: { kind: 'invalid_destination' },
    });
    expect(badDest.digest).toBe(clean.digest);
    expect(
      badDest.anomalies.some((a) => a.kind === 'no_valid_destination' && a.signals.defectInjected === true),
    ).toBe(true);
    expect(clean.anomalies.some((a) => a.kind === 'no_valid_destination')).toBe(false);
  });

  it('separates categories and emits reproducible counterexamples across the routine suite', () => {
    const suite = runRoutineSuite();
    expect(suite.allCounterexamples.length).toBeGreaterThanOrEqual(2);
    for (const c of suite.allCounterexamples) {
      expect(c.rosterId.length).toBeGreaterThan(0);
      expect(c.firstFailedTick).toBeGreaterThanOrEqual(0);
      expect(c.missionRule.length).toBeGreaterThan(0);
      expect(c.smallestRerun).toContain('node --import tsx tools/neon-rally-return/cli.ts');
    }
    expect(suite.checkpointControlSaltPlain.digestMatch).toBe(true);
  });
});
