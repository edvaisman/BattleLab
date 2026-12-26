import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { trueSymmetricSupply } from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { getD142CommanderProfile } from '../d142_true_symmetric_trilogy_and_router_v3/router.js';
import {
  assertD149Seed,
  D149_DEFAULT_DECISION_INTERVAL_TICKS,
  D149_DEFAULT_MAX_TICKS,
  D149_DEFAULT_SEEDS,
  type D149MirrorCommanderId,
  type D149MirrorMatchResult,
  type D149MirrorSuiteSummary,
} from './types.js';

export interface RunD149MirrorOptions {
  readonly commanderId: D149MirrorCommanderId;
  readonly seed: number;
  readonly symmetricExecution?: boolean;
  readonly maxTicks?: number;
  readonly decisionIntervalTicks?: number;
}

export function runD149SupplyMirrorMatch(
  options: RunD149MirrorOptions,
): D149MirrorMatchResult {
  assertD149Seed(options.seed);
  const symmetricExecution = options.symmetricExecution ?? true;
  const maxTicks = options.maxTicks ?? D149_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D149_DEFAULT_DECISION_INTERVAL_TICKS;

  const scenario = trueSymmetricSupply(options.seed);
  const sim = new BattleSimulation(
    scenario,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    symmetricExecution,
  );
  const profile = getD142CommanderProfile(options.commanderId);
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((options.seed ^ 0x51a7c3) >>> 0),
    mulberry32((options.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const f0 = sim.formations.filter((f) => f.armyId === 0);
  const f1 = sim.formations.filter((f) => f.armyId === 1);

  let firstDivTick = -1;
  let firstDivPair = '';
  let firstDivDx = 0;
  let firstDivDz = 0;
  let tick446GoalSumX = 0;
  let tick446GoalSumZ = 0;

  for (let stepIdx = 0; stepIdx < maxTicks; stepIdx += 1) {
    sim.step(undefined, false);

    if (sim.tick === 1 || sim.tick % decisionIntervalTicks === 0) {
      const sides: readonly (0 | 1)[] = sim.tick % 2 === 0 ? [1, 0] : [0, 1];
      for (const side of sides) {
        const armyId: ArmyId = side;
        const extraction = extractLiveLawfulObservation(
          sim,
          armyId,
          'v4_supply_lines',
          maxTicks,
        );
        const decision = profile.decide(
          extraction.observation,
          memories[side],
          rngs[side],
        );
        applyDecisionToLiveSim(sim, armyId, decision, extraction.frame);
      }
    }

    if (sim.tick === 446 && f0[5] && f1[5]) {
      tick446GoalSumX = f0[5].movement.goalX + f1[5].movement.goalX;
      tick446GoalSumZ = f0[5].movement.goalZ + f1[5].movement.goalZ;
    }

    if (firstDivTick === -1) {
      let maxErr = 0;
      let pairName = '';
      let bestDx = 0;
      let bestDz = 0;
      for (let k = 0; k < f0.length; k += 1) {
        const dx = f0[k].centroidX + f1[k].centroidX;
        const dz = f0[k].centroidZ + f1[k].centroidZ;
        const err = Math.hypot(dx, dz);
        if (err > maxErr) {
          maxErr = err;
          pairName = `pair ${k} (${f0[k].name}/${f1[k].name})`;
          bestDx = dx;
          bestDz = dz;
        }
      }
      if (maxErr > 1e-4) {
        firstDivTick = sim.tick;
        firstDivPair = pairName;
        firstDivDx = bestDx;
        firstDivDz = bestDz;
      }
    }

    if (sim.winnerArmyId >= 0) break;
  }

  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  const summaries = sim.getArmySummaries();
  const ctrlDiff = (ct[0] ?? 0) - (ct[1] ?? 0);
  const margin =
    (ctrlDiff / 2400) * 0.5 +
    ((summaries[1].casualties - summaries[0].casualties) / 1500) * 0.5;
  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  return {
    commanderId: options.commanderId,
    seed: options.seed,
    symmetricExecution,
    winnerArmyId,
    ticks: sim.tick,
    ctrlDiff,
    margin,
    firstDivTick,
    firstDivPair,
    firstDivDx,
    firstDivDz,
    tick446GoalSumX,
    tick446GoalSumZ,
  };
}

export function runD149SupplyMirrorSuite(
  commanderId: D149MirrorCommanderId,
  seeds: readonly number[] = D149_DEFAULT_SEEDS,
  symmetricExecution = true,
  maxTicks = D149_DEFAULT_MAX_TICKS,
): D149MirrorSuiteSummary {
  const results = seeds.map((seed) =>
    runD149SupplyMirrorMatch({
      commanderId,
      seed,
      symmetricExecution,
      maxTicks,
    }),
  );

  let seat0Wins = 0;
  let draws = 0;
  let seat1Wins = 0;
  let sumCtrl = 0;
  let sumMargin = 0;
  let minFirstDivTick = Infinity;
  let maxFirstDivTick = -Infinity;

  for (const r of results) {
    if (r.winnerArmyId === 0) seat0Wins += 1;
    else if (r.winnerArmyId === 1) seat1Wins += 1;
    else draws += 1;
    sumCtrl += r.ctrlDiff;
    sumMargin += r.margin;
    if (r.firstDivTick >= 0) {
      if (r.firstDivTick < minFirstDivTick) minFirstDivTick = r.firstDivTick;
      if (r.firstDivTick > maxFirstDivTick) maxFirstDivTick = r.firstDivTick;
    }
  }

  const n = results.length;
  return {
    commanderId,
    symmetricExecution,
    seedCount: n,
    seat0Wins,
    draws,
    seat1Wins,
    seat0Bias: n > 0 ? (seat0Wins - seat1Wins) / n : 0,
    meanCtrlDiff: n > 0 ? sumCtrl / n : 0,
    meanMargin: n > 0 ? sumMargin / n : 0,
    minFirstDivTick: Number.isFinite(minFirstDivTick) ? minFirstDivTick : -1,
    maxFirstDivTick: Number.isFinite(maxFirstDivTick) ? maxFirstDivTick : -1,
    results,
  };
}
