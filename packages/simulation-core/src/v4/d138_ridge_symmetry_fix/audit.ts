import { contestedRidge, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { getD130CommanderProfile } from '../d130_router_v2_tournament/router.js';
import { symmetricRidge } from '../d135_seat_bias_audit/arenas.js';
import { trueSymmetricRidge } from './arenas.js';
import {
  assertD138Seed,
  D138_DEFAULT_DECISION_INTERVAL_TICKS,
  D138_DEFAULT_MAX_TICKS,
  D138_SEALED_SEEDS,
  D138_SEED_MAX,
  D138_SEED_MIN,
  D138_V3_PARITY_EXPECTED_DIGEST,
  D138_V3_PARITY_SEED,
  D138_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D138AuditReport,
  D138BatchSummary,
  D138DivergenceTrace,
  D138MirrorMatchRow,
  D138ModeId,
  D138RootCauseEntry,
} from './types.js';

export const D138_ROOT_CAUSES: readonly D138RootCauseEntry[] = [
  {
    id: 'RC-A',
    file: 'packages/scenario-schema/src/contested.ts',
    lines: '20-41, 100-121',
    summary: 'Z-reflection roster instead of 180-degree rotation',
    mechanism:
      'buildMixedRoster() negates only Z (x unchanged, z = sign*z) while rotating facing by 180 deg (PI vs 0). Active heavy cavalry (Left Wardens, x=-132) spawns on the west wing for both seats while Reserve Wardens (x=+128) spawns on the east wing for both seats.',
  },
  {
    id: 'RC-B',
    file: 'packages/simulation-core/src/deployment.ts & BattleSimulation.ts',
    lines: 'deployment.ts:38-48; BattleSimulation.ts:234, 298',
    summary: 'Sequential army-0-first spawn RNG consumption',
    mechanism:
      'spawnOrder() sorts army 0 formations before army 1, and spawnFormations() consumes a single shared this.rng stream. At tick 0, seat 0 vs seat 1 already differ by max|ax+bx|=0.2756m, max|az+bz|=0.2771m and mismatched initial attackCooldown/hp/stamina/phase; at tick 1 pair 0 diverges in centroid and morale.',
  },
  {
    id: 'RC-C',
    file: 'packages/simulation-core/src/BattleSimulation.ts',
    lines: '954, 1115, 1172, 1208, 1582, 1619, 1678-1679, 1744-1745, 1760-1761, 1972, 1979',
    summary: 'Army-0-first agent loop and shared combat RNG stream',
    mechanism:
      'updateAgents() iterates indices 0..1499 (army 0) before 1500..2999 (army 1), and all cooldown, shield-block, damage-jitter, and projectile-spread rolls share this.rng. Even under forced exact 180-deg mirrored spawn at tick 0, pair 5 diverges on the first kill at tick 776 and snowballs.',
  },
  {
    id: 'RC-D',
    file: 'packages/simulation-core/src/v3/numeric.ts',
    lines: '24-27',
    summary: 'Float32 trig rounding in heading helpers',
    mechanism:
      'sine() and cosine() apply Math.fround(), introducing a 2.679e-8m rounding delta at tick 30 (Reserve Wardens) even under exact 180-deg mirrored spawn.',
  },
  {
    id: 'RC-E',
    file: 'packages/simulation-core/src/v3/armyGeneral.ts',
    lines: '695',
    summary: 'Fixed [0, 1] army iteration order in armyGeneral',
    mechanism:
      'direct() iterates sides in fixed [0, 1] order rather than tick-parity order. Combined with formation listing order (reversing formations shifts 12-seed bias from -0.2500 to -0.5833, ctrl diff -223.7), iteration order amplifies tiny tie-break deltas.',
  },
];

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

function checkConservationAndTrueDead(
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

export function traceD138Divergence(
  mode: D138ModeId,
  seed: number,
  maxTicks = D138_DEFAULT_MAX_TICKS,
): D138DivergenceTrace {
  assertD138Seed(seed);
  const rot180 = mode === 'v4_true_symmetric_ridge';
  const scenario = rot180 ? trueSymmetricRidge(seed) : symmetricRidge(seed);
  const symmetricExecution = rot180;
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, symmetricExecution);
  const rules = getD130CommanderProfile('rules_baseline');
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((seed ^ 0x51a7c3) >>> 0),
    mulberry32((seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const f0 = sim.formations.filter((f) => f.armyId === 0);
  const f1 = sim.formations.filter((f) => f.armyId === 1);
  let spawnMaxDx = 0;
  let spawnMaxDz = 0;
  for (let k = 0; k < f0.length; k += 1) {
    const a = f0[k];
    const b = f1[k];
    for (let s = 0; s < a.initialCount; s += 1) {
      const ia = (a.startAgentIdx + s) * 4;
      const ib = (b.startAgentIdx + s) * 4;
      const dx = rot180
        ? Math.abs(sim.kinematicsA[ia] + sim.kinematicsA[ib])
        : Math.abs(sim.kinematicsA[ia] - sim.kinematicsA[ib]);
      const dz = Math.abs(sim.kinematicsA[ia + 1] + sim.kinematicsA[ib + 1]);
      if (dx > spawnMaxDx) spawnMaxDx = dx;
      if (dz > spawnMaxDz) spawnMaxDz = dz;
    }
  }

  let firstPosDivTick = -1;
  let firstPosDivDetail = '';
  let firstMoraleDivTick = -1;
  let firstMoraleDivDetail = '';
  let firstDmgDivTick = -1;
  let firstDmgDivDetail = '';
  let firstInsideDivTick = -1;
  let firstInsideDivDetail = '';
  let firstCtrlDivTick = -1;
  let firstCtrlDivDetail = '';

  for (let i = 0; i < maxTicks; i += 1) {
    sim.step(undefined, false);

    if (sim.tick === 1 || sim.tick % D138_DEFAULT_DECISION_INTERVAL_TICKS === 0) {
      for (const side of [0, 1] as const) {
        const ext = extractLiveLawfulObservation(sim, side, 'v3_contested_ridge', maxTicks);
        const dec = rules.decide(ext.observation, memories[side], rngs[side]);
        applyDecisionToLiveSim(sim, side, dec, ext.frame);
      }
    }

    if (firstPosDivTick < 0) {
      for (let k = 0; k < f0.length; k += 1) {
        const a = f0[k];
        const b = f1[k];
        const dcx = rot180 ? Math.abs(a.centroidX + b.centroidX) : Math.abs(a.centroidX - b.centroidX);
        const dcz = Math.abs(a.centroidZ + b.centroidZ);
        if (dcx > 1e-4 || dcz > 1e-4) {
          firstPosDivTick = sim.tick;
          firstPosDivDetail = `pair ${k} (${a.name}): dcx=${dcx.toExponential(3)}, dcz=${dcz.toExponential(3)}`;
          break;
        }
      }
    }

    if (firstMoraleDivTick < 0) {
      for (let k = 0; k < f0.length; k += 1) {
        const a = f0[k];
        const b = f1[k];
        if (Math.abs(a.morale - b.morale) > 1e-4) {
          firstMoraleDivTick = sim.tick;
          firstMoraleDivDetail = `pair ${k} (${a.name}): A=${a.morale.toFixed(5)} vs B=${b.morale.toFixed(5)}`;
          break;
        }
      }
    }

    if (firstDmgDivTick < 0) {
      for (let k = 0; k < f0.length; k += 1) {
        const a = f0[k];
        const b = f1[k];
        if (a.deaths !== b.deaths || a.kills !== b.kills) {
          firstDmgDivTick = sim.tick;
          firstDmgDivDetail = `pair ${k} (${a.name}): A(d=${a.deaths},k=${a.kills}) vs B(d=${b.deaths},k=${b.kills})`;
          break;
        }
      }
    }

    const inside = sim.mission?.current.score.inside ?? [0, 0];
    if (firstInsideDivTick < 0 && inside[0] !== inside[1]) {
      firstInsideDivTick = sim.tick;
      firstInsideDivDetail = `inside=[${inside[0]},${inside[1]}]`;
    }

    const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
    if (firstCtrlDivTick < 0 && ct[0] !== ct[1]) {
      firstCtrlDivTick = sim.tick;
      firstCtrlDivDetail = `ctrl=[${ct[0]},${ct[1]}]`;
    }

    if (sim.winnerArmyId >= 0) break;
  }

  return {
    mode,
    seed,
    symmetricExecution,
    spawnMaxDx: Number(spawnMaxDx.toFixed(6)),
    spawnMaxDz: Number(spawnMaxDz.toFixed(6)),
    firstPosDivTick,
    firstPosDivDetail,
    firstMoraleDivTick,
    firstMoraleDivDetail,
    firstDmgDivTick,
    firstDmgDivDetail,
    firstInsideDivTick,
    firstInsideDivDetail,
    firstCtrlDivTick,
    firstCtrlDivDetail,
  };
}

export function runD138MirrorBatch(
  mode: D138ModeId,
  seeds: readonly number[] = D138_SEALED_SEEDS,
  maxTicks = D138_DEFAULT_MAX_TICKS,
  decisionIntervalTicks = D138_DEFAULT_DECISION_INTERVAL_TICKS,
): D138BatchSummary {
  const symmetricExecution = mode === 'v4_true_symmetric_ridge';
  const rows: D138MirrorMatchRow[] = [];
  let seat0Wins = 0;
  let draws = 0;
  let seat1Wins = 0;
  let sumCtrl = 0;
  let sumCas = 0;
  let sumMargin = 0;
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

  for (const seed of seeds) {
    assertD138Seed(seed);
    const scenario = symmetricExecution ? trueSymmetricRidge(seed) : symmetricRidge(seed);
    const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, symmetricExecution);
    const rules = getD130CommanderProfile('rules_baseline');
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
        for (const side of [0, 1] as const) {
          const armyId: ArmyId = side;
          const ext = extractLiveLawfulObservation(sim, armyId, 'v3_contested_ridge', maxTicks);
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
      mode,
      seed,
      ticks: sim.tick,
      winnerArmyId,
      controlTicks: [ct[0] ?? 0, ct[1] ?? 0],
      controlDiffSeat0MinusSeat1: ctrlDiff,
      casualties: [summaries[0].casualties, summaries[1].casualties],
      casualtyDiffSeat0MinusSeat1: casDiff,
      scoreMarginSeat0MinusSeat1: Number(scoreMargin.toFixed(6)),
      conservationViolations: consV,
      trueDeadViolations: tdV,
      fogLeakViolations: fogV,
      nanViolations: nanV,
    });
  }

  const n = Math.max(1, seeds.length);
  return {
    mode,
    symmetricExecution,
    seeds: seeds.length,
    seat0Wins,
    draws,
    seat1Wins,
    seat0Bias: Number(((seat0Wins - seat1Wins) / n).toFixed(4)),
    meanControlDiff: Number((sumCtrl / n).toFixed(2)),
    meanCasualtyDiff: Number((sumCas / n).toFixed(2)),
    meanScoreMargin: Number((sumMargin / n).toFixed(6)),
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    rows,
  };
}

export function verifyD138V3Parity(): {
  seed: number;
  tick: number;
  digest: string;
  expected: string;
  pass: boolean;
} {
  const sim = new BattleSimulation(contestedRidge(D138_V3_PARITY_SEED), false);
  for (let i = 0; i < D138_V3_PARITY_TICK; i += 1) {
    sim.step(undefined, false);
  }
  const digest = sim.getStateDigest();
  return {
    seed: D138_V3_PARITY_SEED,
    tick: D138_V3_PARITY_TICK,
    digest,
    expected: D138_V3_PARITY_EXPECTED_DIGEST,
    pass: digest === D138_V3_PARITY_EXPECTED_DIGEST,
  };
}

export function runD138Audit(
  seeds: readonly number[] = D138_SEALED_SEEDS,
  maxTicks = D138_DEFAULT_MAX_TICKS,
  decisionIntervalTicks = D138_DEFAULT_DECISION_INTERVAL_TICKS,
): D138AuditReport {
  const parity = verifyD138V3Parity();
  const divergenceBefore = traceD138Divergence('v4_symmetric_ridge', seeds[0], maxTicks);
  const divergenceAfter = traceD138Divergence('v4_true_symmetric_ridge', seeds[0], maxTicks);
  const before = runD138MirrorBatch('v4_symmetric_ridge', seeds, maxTicks, decisionIntervalTicks);
  const after = runD138MirrorBatch('v4_true_symmetric_ridge', seeds, maxTicks, decisionIntervalTicks);

  const reportBase = {
    delivery: 138 as const,
    seedPartition: {
      min: D138_SEED_MIN,
      max: D138_SEED_MAX,
      sealedSeeds: [...seeds],
    },
    maxTicks,
    decisionIntervalTicks,
    v3ParitySeed: parity.seed,
    v3ParityTick: parity.tick,
    v3ParityDigest: parity.digest,
    v3ParityExpected: parity.expected,
    v3ParityPass: parity.pass,
    rootCauses: [...D138_ROOT_CAUSES],
    divergenceBefore,
    divergenceAfter,
    before,
    after,
  };

  return {
    ...reportBase,
    reportDigest: fnv1aHex(JSON.stringify(reportBase)),
  };
}
