import { describe, expect, it } from 'vitest';
import { profileGame } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  createV4DeputiesState,
  getHierarchyReport,
  handbackLoan,
  incapacitateOfficer,
  issueDeputyCommand,
  loanSubformationToSector,
  registerCommanderMandate,
  reportOfficerDelay,
  reuniteSubformation,
  splitSubformation,
} from '@battlelab/simulation-core';

const BASE_SEED = 95_000_000;

function makeSim(seed = BASE_SEED): BattleSimulation {
  const scenario = profileGame('v3_contested_ridge', seed);
  if (!scenario) throw new Error(`Missing scenario v3_contested_ridge for seed ${seed}`);
  return new BattleSimulation(scenario, false);
}

describe('V4 Build III Team 3 — Trustworthy Deputies & Honest Subformation Split', () => {
  it('enforces geographic limits, deadlines, overrides, contingencies, officer delay & succession in one hierarchy', () => {
    const sim = makeSim(95_000_000);
    sim.v4Deputies = createV4DeputiesState(true);
    const f0 = sim.formations[0];

    registerCommanderMandate(sim, sim.v4Deputies, {
      id: 'cmdr-alpha',
      name: 'Alpha Sector Commander',
      armyId: f0.armyId,
      sectorId: 'north-ridge',
      formationIndices: [0],
      mission: 'Hold north ridge and screen flank until deadline',
      geographicLimit: { minX: -120, maxX: 120, minZ: -120, maxZ: 120 },
      deadlineTick: 40,
      initialReserveCount: 10,
      contingency: {
        id: 'cont-alpha-1',
        trigger: 'deadline_pressure',
        threshold: 5,
        action: 'fallback',
        fallbackX: f0.anchorX,
        fallbackZ: f0.anchorZ,
      },
      officer: { id: 'off-1', name: 'Capt. Vance', rank: 'Captain' },
      deputyPool: [
        { id: 'off-2', name: 'Lt. Hale', rank: 'Lieutenant' },
        { id: 'off-3', name: 'Sgt. Roe', rank: 'Sergeant' },
      ],
    });

    // 1. Out-of-bounds command must be refused_with_cause with receipt
    const refused = issueDeputyCommand(sim, sim.v4Deputies, {
      issuerId: 'hq',
      commanderId: 'cmdr-alpha',
      targetUnitId: f0.id,
      parentFormationIdx: 0,
      kind: 'advance',
      goalX: 999,
      goalZ: -999,
      deadlineTick: 80,
    });
    expect(refused.command.outcome).toBe('refused_with_cause');
    expect(refused.receipt?.outcome).toBe('refused_with_cause');

    // 2. Active command overridden by newer command on same targetUnitId
    const cmd1 = issueDeputyCommand(sim, sim.v4Deputies, {
      issuerId: 'hq',
      commanderId: 'cmdr-alpha',
      targetUnitId: f0.id,
      parentFormationIdx: 0,
      kind: 'hold',
      goalX: f0.anchorX,
      goalZ: f0.anchorZ,
      deadlineTick: 30,
    });
    const cmd2 = issueDeputyCommand(sim, sim.v4Deputies, {
      issuerId: 'hq',
      commanderId: 'cmdr-alpha',
      targetUnitId: f0.id,
      parentFormationIdx: 0,
      kind: 'screen',
      goalX: f0.anchorX + 10,
      goalZ: f0.anchorZ,
      deadlineTick: 20,
    });
    expect(cmd1.command.outcome).toBe('overridden');
    expect(cmd1.command.overriddenByCommandId).toBe(cmd2.command.id);

    // 3. Officer delay & incapacitation -> succession chain
    reportOfficerDelay(sim, sim.v4Deputies, 'cmdr-alpha', 5, 'runner_delayed_by_fog');
    const loss = incapacitateOfficer(sim, sim.v4Deputies, 'cmdr-alpha', 'shell_fragment');
    expect(loss.lostOfficerId).toBe('off-1');
    expect(loss.successorId).toBe('off-2');
    expect(sim.v4Deputies.commanders['cmdr-alpha'].officer.successionChain).toEqual([
      'off-1',
      'off-2',
    ]);

    // Step past deadline so contingency triggers and non-subformation command resolves as late
    for (let i = 0; i < 45; i++) sim.step();

    expect(sim.v4Deputies.commanders['cmdr-alpha'].contingency.triggered).toBe(true);
    expect(sim.v4Deputies.commanders['cmdr-alpha'].fallbackExecuted).toBe(true);

    const report = getHierarchyReport(sim.v4Deputies);
    expect(report.outcomeCounters.refused_with_cause).toBe(1);
    expect(report.outcomeCounters.overridden).toBe(1);
    expect(report.outcomeCounters.late).toBeGreaterThanOrEqual(1);
    expect(report.outcomeCounters.silently_abandoned).toBe(0);
    expect(report.invariantViolations).toEqual([]);
    expect(report.invariantChecksRun).toBe(45);
  });

  it('splits detached people into a separate commandable subformation, executes a distinct order, and reunites with exact conservation', () => {
    const sim = makeSim(95_000_001);
    sim.v4Deputies = createV4DeputiesState(true);
    const f0 = sim.formations[0];

    registerCommanderMandate(sim, sim.v4Deputies, {
      id: 'cmdr-left',
      name: 'Left Wing Commander',
      armyId: f0.armyId,
      sectorId: 'west-ridge',
      formationIndices: [0],
      mission: 'Hold west ridge and detach flankers',
      geographicLimit: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
      deadlineTick: 400,
      initialReserveCount: 16,
      contingency: {
        id: 'cont-left',
        trigger: 'casualty_ratio',
        threshold: 0.4,
        action: 'fallback',
        fallbackX: f0.anchorX,
        fallbackZ: f0.anchorZ,
      },
      officer: { id: 'left-1', name: 'Maj. Cole', rank: 'Major' },
      deputyPool: [{ id: 'left-2', name: 'Capt. Ward', rank: 'Captain' }],
    });

    const detachCount = Math.min(12, Math.max(4, Math.floor(f0.aliveCount * 0.25)));
    const goalX = f0.anchorX + 18;
    const goalZ = f0.anchorZ + 12;

    const { subformation, command } = splitSubformation(sim, sim.v4Deputies, {
      parentFormationIdx: 0,
      commanderId: 'cmdr-left',
      count: detachCount,
      orderKind: 'flank',
      goalX,
      goalZ,
      deadlineTick: 300,
    });
    expect(subformation.active).toBe(true);
    expect(subformation.agentIndices.length).toBe(detachCount);
    expect(command.outcome).toBeUndefined();

    const initialSubX = sim.kinematicsA[subformation.agentIndices[0] * 4];
    const initialSubZ = sim.kinematicsA[subformation.agentIndices[0] * 4 + 1];

    // Step simulation so detached subformation physically moves to execute its distinct order
    for (let i = 0; i < 160; i++) sim.step();

    const afterSubX = sim.kinematicsA[subformation.agentIndices[0] * 4];
    const afterSubZ = sim.kinematicsA[subformation.agentIndices[0] * 4 + 1];
    const movedDist = Math.hypot(afterSubX - initialSubX, afterSubZ - initialSubZ);
    expect(movedDist).toBeGreaterThan(2.0);

    // Reunite and assert exact conservation
    const conservation = reuniteSubformation(sim, sim.v4Deputies, subformation.id);
    expect(conservation.exactMatch).toBe(true);
    expect(conservation.countBefore).toBe(conservation.countAfter);
    expect(conservation.maxHpBefore).toBe(conservation.maxHpAfter);
    expect(conservation.hpBefore).toBe(conservation.hpAfter);
    expect(conservation.ammoBefore).toBe(conservation.ammoAfter);
    expect(conservation.staminaBefore).toBe(conservation.staminaAfter);
    expect(conservation.fatigueBefore).toBe(conservation.fatigueAfter);
    expect(conservation.gearBefore).toBe(conservation.gearAfter);

    const report = getHierarchyReport(sim.v4Deputies);
    expect(report.activeSubformationCount).toBe(0);
    expect(report.outcomeCounters.silently_abandoned).toBe(0);
    expect(report.outcomeCounters.achieved).toBeGreaterThanOrEqual(1);
    expect(report.invariantViolations).toEqual([]);
    expect(report.invariantChecksRun).toBeGreaterThanOrEqual(160);
  });

  it('supports unequal ad hoc group loans across sectors with command transfer, handback, and regroup', () => {
    const sim = makeSim(95_000_002);
    sim.v4Deputies = createV4DeputiesState(true);
    const f0 = sim.formations[0];
    const sameArmyIdx = sim.formations.findIndex((f, i) => i > 0 && f.armyId === f0.armyId);
    const f1 = sim.formations[sameArmyIdx >= 0 ? sameArmyIdx : 1];

    registerCommanderMandate(sim, sim.v4Deputies, {
      id: 'cmdr-a',
      name: 'Sector A Commander',
      armyId: f0.armyId,
      sectorId: 'sector-a',
      formationIndices: [0],
      mission: 'Hold Sector A',
      geographicLimit: { minX: -250, maxX: 250, minZ: -250, maxZ: 250 },
      deadlineTick: 500,
      initialReserveCount: 20,
      contingency: {
        id: 'cont-a',
        trigger: 'casualty_ratio',
        threshold: 0.5,
        action: 'fallback',
        fallbackX: f0.anchorX,
        fallbackZ: f0.anchorZ,
      },
      officer: { id: 'a-1', name: 'Capt. North', rank: 'Captain' },
      deputyPool: [{ id: 'a-2', name: 'Lt. Ash', rank: 'Lieutenant' }],
    });

    registerCommanderMandate(sim, sim.v4Deputies, {
      id: 'cmdr-b',
      name: 'Sector B Commander',
      armyId: f0.armyId,
      sectorId: 'sector-b',
      formationIndices: [sameArmyIdx >= 0 ? sameArmyIdx : 1],
      mission: 'Defend Sector B',
      geographicLimit: { minX: -250, maxX: 250, minZ: -250, maxZ: 250 },
      deadlineTick: 500,
      initialReserveCount: 5,
      contingency: {
        id: 'cont-b',
        trigger: 'casualty_ratio',
        threshold: 0.5,
        action: 'fallback',
        fallbackX: f1.anchorX,
        fallbackZ: f1.anchorZ,
      },
      officer: { id: 'b-1', name: 'Capt. South', rank: 'Captain' },
      deputyPool: [{ id: 'b-2', name: 'Lt. Birch', rank: 'Lieutenant' }],
    });

    // Unequal ad hoc loan: 7 agents detached from Sector A loaned to Sector B
    const { subformation } = splitSubformation(sim, sim.v4Deputies, {
      parentFormationIdx: 0,
      commanderId: 'cmdr-a',
      count: 7,
      orderKind: 'escort',
      goalX: f0.anchorX + 6,
      goalZ: f0.anchorZ,
      deadlineTick: 250,
    });

    const { loan } = loanSubformationToSector(sim, sim.v4Deputies, {
      fromCommanderId: 'cmdr-a',
      toCommanderId: 'cmdr-b',
      subformationId: subformation.id,
      returnByTick: 200,
      reason: 'reinforce_threatened_sector_b',
      newGoalX: f1.anchorX,
      newGoalZ: f1.anchorZ,
    });
    expect(sim.v4Deputies.subformations[subformation.id].commanderId).toBe('cmdr-b');
    expect(loan.agentCount).toBe(7);

    for (let i = 0; i < 40; i++) sim.step();

    const { loan: returned } = handbackLoan(
      sim,
      sim.v4Deputies,
      loan.id,
      f0.anchorX,
      f0.anchorZ,
    );
    expect(sim.v4Deputies.subformations[subformation.id].commanderId).toBe('cmdr-a');
    expect(['handed_back', 'recalled_partial']).toContain(returned.status);

    for (let i = 0; i < 20; i++) sim.step();
    const rec = reuniteSubformation(sim, sim.v4Deputies, subformation.id);
    expect(rec.exactMatch).toBe(true);

    const report = getHierarchyReport(sim.v4Deputies);
    expect(report.loans.length).toBe(1);
    expect(report.outcomeCounters.silently_abandoned).toBe(0);
    expect(report.invariantViolations).toEqual([]);
  });

  it('produces bit-exact save/resume digests with v4Deputies active', () => {
    const simA = makeSim(95_000_003);
    simA.v4Deputies = createV4DeputiesState(true);
    const f0 = simA.formations[0];

    registerCommanderMandate(simA, simA.v4Deputies, {
      id: 'cmdr-sr',
      name: 'SaveResume Commander',
      armyId: f0.armyId,
      sectorId: 'center',
      formationIndices: [0],
      mission: 'Verify deterministic checkpointing',
      geographicLimit: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
      deadlineTick: 200,
      initialReserveCount: 10,
      contingency: {
        id: 'cont-sr',
        trigger: 'deadline_pressure',
        threshold: 20,
        action: 'fallback',
        fallbackX: f0.anchorX,
        fallbackZ: f0.anchorZ,
      },
      officer: { id: 'sr-1', name: 'Capt. Gray', rank: 'Captain' },
      deputyPool: [{ id: 'sr-2', name: 'Lt. Frost', rank: 'Lieutenant' }],
    });

    splitSubformation(simA, simA.v4Deputies, {
      parentFormationIdx: 0,
      commanderId: 'cmdr-sr',
      count: 6,
      orderKind: 'flank',
      goalX: f0.anchorX + 12,
      goalZ: f0.anchorZ + 8,
      deadlineTick: 150,
    });

    for (let i = 0; i < 25; i++) simA.step();
    const snap = simA.captureSnapshot();

    const simB = makeSim(95_000_003);
    simB.restoreSnapshot(snap);
    expect(simB.getStateDigest()).toBe(simA.getStateDigest());

    for (let i = 0; i < 25; i++) {
      simA.step();
      simB.step();
    }
    expect(simB.getStateDigest()).toBe(simA.getStateDigest());
  });

  it('preserves default V3 v3_contested_ridge bit-for-bit when v4Deputies is not enabled', () => {
    const sim1 = makeSim(95_000_004);
    const sim2 = makeSim(95_000_004);
    expect(sim1.v4Deputies).toBeUndefined();
    for (let i = 0; i < 30; i++) {
      sim1.step();
      sim2.step();
    }
    expect(sim1.getStateDigest()).toBe(sim2.getStateDigest());
    expect(sim1.captureSnapshot().v4Deputies).toBeUndefined();
  });

  it('maintains zero invariant violations and zero silent abandonments across seeds 95000000-95000005', () => {
    for (let seed = 95_000_000; seed <= 95_000_005; seed++) {
      const sim = makeSim(seed);
      sim.v4Deputies = createV4DeputiesState(true);
      const f0 = sim.formations[0];

      registerCommanderMandate(sim, sim.v4Deputies, {
        id: `cmdr-${seed}`,
        name: 'Sweep Commander',
        armyId: f0.armyId,
        sectorId: 'sweep-sector',
        formationIndices: [0],
        mission: 'Seed sweep verification',
        geographicLimit: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
        deadlineTick: 250,
        initialReserveCount: 8,
        contingency: {
          id: `cont-${seed}`,
          trigger: 'casualty_ratio',
          threshold: 0.4,
          action: 'fallback',
          fallbackX: f0.anchorX,
          fallbackZ: f0.anchorZ,
        },
        officer: { id: `off-${seed}-1`, name: 'Lead Officer', rank: 'Captain' },
        deputyPool: [{ id: `off-${seed}-2`, name: 'Deputy Officer', rank: 'Lieutenant' }],
      });

      const { subformation } = splitSubformation(sim, sim.v4Deputies, {
        parentFormationIdx: 0,
        commanderId: `cmdr-${seed}`,
        count: 5,
        orderKind: 'screen',
        goalX: f0.anchorX + 10,
        goalZ: f0.anchorZ + 5,
        deadlineTick: 180,
      });

      for (let i = 0; i < 30; i++) sim.step();
      const rec = reuniteSubformation(sim, sim.v4Deputies, subformation.id);
      const report = getHierarchyReport(sim.v4Deputies);
      expect(rec.exactMatch).toBe(true);
      expect(report.outcomeCounters.silently_abandoned).toBe(0);
      expect(report.invariantViolations).toEqual([]);
    }
  });
});
