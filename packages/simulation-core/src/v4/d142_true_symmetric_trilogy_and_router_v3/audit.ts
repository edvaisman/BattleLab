import { contestedRidge, supplyLines, type ArmyId, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { getD130CommanderProfile } from '../d130_router_v2_tournament/router.js';
import { symmetricCrossing } from '../d135_seat_bias_audit/arenas.js';
import { trueSymmetricCrossing, trueSymmetricSupply } from './arenas.js';
import {
  assertD142Seed,
  D142_AUDIT_SEEDS,
  D142_DEFAULT_DECISION_INTERVAL_TICKS,
  D142_DEFAULT_MAX_TICKS,
  D142_SEED_MAX,
  D142_SEED_MIN,
  D142_V3_PARITY_EXPECTED_DIGEST,
  D142_V3_PARITY_SEED,
  D142_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D142MirrorBatchSummary,
  D142MirrorMatchRow,
  D142SpawnAsymmetry,
  D142SymmetryAuditReport,
  D142V3ParityCheck,
} from './types.js';

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + (i & 255);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function checkConservationAndTrueDead(
  sim: BattleSimulation,
  prevDeathsByForm: number[],
): { conservationViolations: number; trueDeadViolations: number } {
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  const pop = sim.getPopulationCounts();
  if (pop.alive + pop.dead + pop.withdrawn !== pop.totalRepresented) {
    conservationViolations += 1;
  }
  for (let i = 0; i < sim.formations.length; i += 1) {
    const f = sim.formations[i];
    if (f.aliveCount < 0 || f.deaths < 0 || f.routingCount < 0) conservationViolations += 1;
    if (f.routingCount > f.aliveCount) conservationViolations += 1;
    if (f.aliveCount + f.deaths > f.initialCount) conservationViolations += 1;
    if (f.deaths < prevDeathsByForm[i]) trueDeadViolations += 1;
    prevDeathsByForm[i] = f.deaths;
  }
  return { conservationViolations, trueDeadViolations };
}

export function measureSpawnAsymmetry(
  sim: BattleSimulation,
  rot180: boolean,
): D142SpawnAsymmetry {
  const f0 = sim.formations.filter((f) => f.armyId === 0);
  const f1 = sim.formations.filter((f) => f.armyId === 1);
  let maxAbsDx = 0;
  let maxAbsDz = 0;
  let pairCount = 0;
  for (let k = 0; k < Math.min(f0.length, f1.length); k += 1) {
    const a = f0[k];
    const b = f1[k];
    const count = Math.min(a.initialCount, b.initialCount);
    for (let s = 0; s < count; s += 1) {
      const ia = (a.startAgentIdx + s) * 4;
      const ib = (b.startAgentIdx + s) * 4;
      const dx = rot180
        ? Math.abs(sim.kinematicsA[ia] + sim.kinematicsA[ib])
        : Math.abs(sim.kinematicsA[ia] - sim.kinematicsA[ib]);
      const dz = Math.abs(sim.kinematicsA[ia + 1] + sim.kinematicsA[ib + 1]);
      if (dx > maxAbsDx) maxAbsDx = dx;
      if (dz > maxAbsDz) maxAbsDz = dz;
      pairCount += 1;
    }
  }
  return {
    maxAbsDx: Number(maxAbsDx.toFixed(6)),
    maxAbsDz: Number(maxAbsDz.toFixed(6)),
    pairCount,
  };
}

export function runD142MirrorBatch(options: {
  arena: 'crossing' | 'supply';
  mode: 'before' | 'after';
  seeds?: readonly number[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D142MirrorBatchSummary {
  const { arena, mode } = options;
  const seeds = options.seeds ?? D142_AUDIT_SEEDS;
  const maxTicks = options.maxTicks ?? D142_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D142_DEFAULT_DECISION_INTERVAL_TICKS;
  const symmetricExecution = mode === 'after';
  const rot180 = arena === 'supply' || mode === 'after';
  const logicalTheater = arena === 'crossing' ? 'v3_mixed_crossing' : 'v4_supply_lines';

  const buildScenario = (seed: number): ScenarioV1 => {
    if (arena === 'crossing') {
      return mode === 'after' ? trueSymmetricCrossing(seed) : symmetricCrossing(seed);
    }
    return mode === 'after' ? trueSymmetricSupply(seed) : supplyLines(seed);
  };

  const scenarioId =
    arena === 'crossing'
      ? mode === 'after'
        ? 'v4_true_symmetric_crossing'
        : 'v4_symmetric_crossing'
      : mode === 'after'
        ? 'v4_true_symmetric_supply'
        : 'v4_supply_lines';

  const rules = getD130CommanderProfile('rules_baseline');
  const rows: D142MirrorMatchRow[] = [];
  let seat0Wins = 0;
  let draws = 0;
  let seat1Wins = 0;
  let sumCtrl = 0;
  let sumCas = 0;
  let sumMargin = 0;
  let maxSpawnAbsDx = 0;
  let maxSpawnAbsDz = 0;
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

  for (const seed of seeds) {
    assertD142Seed(seed);
    const scenario = buildScenario(seed);
    const sim = new BattleSimulation(
      scenario,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      symmetricExecution,
    );
    const spawnAsym = measureSpawnAsymmetry(sim, rot180);
    if (spawnAsym.maxAbsDx > maxSpawnAbsDx) maxSpawnAbsDx = spawnAsym.maxAbsDx;
    if (spawnAsym.maxAbsDz > maxSpawnAbsDz) maxSpawnAbsDz = spawnAsym.maxAbsDz;

    const memories = [createInitialMemory(), createInitialMemory()] as const;
    const rngs = [
      mulberry32((seed ^ 0x51a7c3) >>> 0),
      mulberry32((seed ^ 0x9b3e1d) >>> 0),
    ] as const;

    const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
    let consV = 0;
    let tdV = 0;
    let fogV = 0;
    let nanV = 0;

    for (let i = 0; i < maxTicks; i += 1) {
      sim.step(undefined, false);
      if (sim.tick === 1 || sim.tick % decisionIntervalTicks === 0) {
        const sides: readonly (0 | 1)[] =
          symmetricExecution && sim.tick % 2 === 0 ? [1, 0] : [0, 1];
        for (const side of sides) {
          const armyId: ArmyId = side;
          const ext = extractLiveLawfulObservation(sim, armyId, logicalTheater, maxTicks);
          fogV += ext.fogLeakViolations;
          if (
            !Number.isFinite(ext.observation.objectiveDelta) ||
            !Number.isFinite(ext.observation.own.supply) ||
            !Number.isFinite(ext.observation.own.morale)
          ) {
            nanV += 1;
          }
          const dec = rules.decide(ext.observation, memories[side], rngs[side]);
          applyDecisionToLiveSim(sim, armyId, dec, ext.frame);
        }
        const audit = checkConservationAndTrueDead(sim, prevDeathsByForm);
        consV += audit.conservationViolations;
        tdV += audit.trueDeadViolations;
      }
      if (sim.winnerArmyId >= 0) break;
    }

    const finalAudit = checkConservationAndTrueDead(sim, prevDeathsByForm);
    consV += finalAudit.conservationViolations;
    tdV += finalAudit.trueDeadViolations;

    const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
    const summaries = sim.getArmySummaries();
    const ctrlDiff = (ct[0] ?? 0) - (ct[1] ?? 0);
    const casDiff = summaries[0].casualties - summaries[1].casualties;
    const scoreMargin =
      (ctrlDiff / 2400) * 0.5 + ((summaries[1].casualties - summaries[0].casualties) / 1500) * 0.5;

    let winnerArmyId: -1 | 0 | 1 =
      sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
    if (winnerArmyId < 0) {
      if (ctrlDiff > 0) winnerArmyId = 0;
      else if (ctrlDiff < 0) winnerArmyId = 1;
    }

    if (winnerArmyId === 0) seat0Wins += 1;
    else if (winnerArmyId === 1) seat1Wins += 1;
    else draws += 1;

    sumCtrl += ctrlDiff;
    sumCas += casDiff;
    sumMargin += scoreMargin;
    conservationViolations += consV;
    trueDeadViolations += tdV;
    fogLeakViolations += fogV;
    nanViolations += nanV;

    rows.push({
      arena,
      mode,
      seed,
      ticks: sim.tick,
      winnerArmyId,
      controlTicks: [ct[0] ?? 0, ct[1] ?? 0],
      controlDiffSeat0MinusSeat1: ctrlDiff,
      casualties: [summaries[0].casualties, summaries[1].casualties],
      casualtyDiffSeat0MinusSeat1: casDiff,
      scoreMarginSeat0MinusSeat1: Number(scoreMargin.toFixed(6)),
      spawnMaxAbsDx: spawnAsym.maxAbsDx,
      spawnMaxAbsDz: spawnAsym.maxAbsDz,
      conservationViolations: consV,
      trueDeadViolations: tdV,
      fogLeakViolations: fogV,
      nanViolations: nanV,
    });
  }

  const n = Math.max(1, seeds.length);
  return {
    arena,
    mode,
    scenarioId,
    symmetricExecution,
    seeds: [...seeds],
    seat0Wins,
    draws,
    seat1Wins,
    seat0Bias: Number(((seat0Wins - seat1Wins) / n).toFixed(4)),
    meanCtrlDiff: Number((sumCtrl / n).toFixed(2)),
    meanCasDiff: Number((sumCas / n).toFixed(2)),
    meanMargin: Number((sumMargin / n).toFixed(6)),
    maxSpawnAbsDx: Number(maxSpawnAbsDx.toFixed(6)),
    maxSpawnAbsDz: Number(maxSpawnAbsDz.toFixed(6)),
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    rows,
  };
}

export function runD142V3ParityCheck(): D142V3ParityCheck {
  const sim = new BattleSimulation(contestedRidge(D142_V3_PARITY_SEED), false);
  for (let t = 0; t < D142_V3_PARITY_TICK; t += 1) {
    sim.step(undefined, false);
  }
  const digest = sim.getStateDigest();
  return {
    seed: D142_V3_PARITY_SEED,
    tick: sim.tick,
    digest,
    expected: D142_V3_PARITY_EXPECTED_DIGEST,
    pass: digest === D142_V3_PARITY_EXPECTED_DIGEST,
  };
}

export function runD142SymmetryAudit(
  seeds: readonly number[] = D142_AUDIT_SEEDS,
  maxTicks = D142_DEFAULT_MAX_TICKS,
): D142SymmetryAuditReport {
  const crossingBefore = runD142MirrorBatch({ arena: 'crossing', mode: 'before', seeds, maxTicks });
  const crossingAfter = runD142MirrorBatch({ arena: 'crossing', mode: 'after', seeds, maxTicks });
  const supplyBefore = runD142MirrorBatch({ arena: 'supply', mode: 'before', seeds, maxTicks });
  const supplyAfter = runD142MirrorBatch({ arena: 'supply', mode: 'after', seeds, maxTicks });
  const v3Parity = runD142V3ParityCheck();

  const digestPayload = JSON.stringify({
    delivery: 142,
    seeds,
    crossingBefore: { w: [crossingBefore.seat0Wins, crossingBefore.draws, crossingBefore.seat1Wins], bias: crossingBefore.seat0Bias },
    crossingAfter: { w: [crossingAfter.seat0Wins, crossingAfter.draws, crossingAfter.seat1Wins], bias: crossingAfter.seat0Bias },
    supplyBefore: { w: [supplyBefore.seat0Wins, supplyBefore.draws, supplyBefore.seat1Wins], bias: supplyBefore.seat0Bias },
    supplyAfter: { w: [supplyAfter.seat0Wins, supplyAfter.draws, supplyAfter.seat1Wins], bias: supplyAfter.seat0Bias },
    v3Parity,
  });

  return {
    delivery: 142,
    seedMin: D142_SEED_MIN,
    seedMax: D142_SEED_MAX,
    crossingBefore,
    crossingAfter,
    supplyBefore,
    supplyAfter,
    v3Parity,
    reportDigest: fnv1aHex(digestPayload),
  };
}
