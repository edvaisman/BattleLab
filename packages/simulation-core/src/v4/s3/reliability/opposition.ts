import {
  DEFAULT_ASSUMPTIONS,
  type ArmyId,
  type ScenarioV1,
  type TacticalStance,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT } from '../../../types.js';
import {
  assertTeam12Seed,
  type OppositionComparisonReport,
  type OppositionMode,
  type OppositionSeedRun,
  type OppositionSideStats,
} from './types.js';

/**
 * Fair mirrored scenario: identical rosters, terrain, and assumptions.
 * Only side 1's opening tactical stance/policy differs between `baseline` and `flanking`.
 * Zero hidden-state leakage: adaptive decisions only read public formation summary metrics.
 */
export function buildOppositionScenario(
  seed: number,
  mode: OppositionMode,
  armySizePerSide = 240,
): ScenarioV1 {
  assertTeam12Seed(seed);
  const infCount = Math.floor(armySizePerSide * 0.5);
  const archCount = Math.floor(armySizePerSide * 0.25);
  const cavCount = Math.floor((armySizePerSide - infCount - archCount) / 2);
  const cavRem = armySizePerSide - infCount - archCount - cavCount * 2;

  return {
    schemaVersion: 1,
    id: `v4_s3_t12_opp_${mode}_${seed}`,
    name: `T12 Opposition (${mode})`,
    description: 'Fair mirrored opposition benchmark with zero hidden-state leakage',
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: 'large',
      seed: seed % 99_999,
      hillHeight: 0.15,
      forestDensity: 0.1,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Defender Baseline',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#93c5fd',
      },
      {
        id: 1,
        name: mode === 'flanking' ? 'Red-Team Flanking' : 'Fair Baseline Opposition',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fca5a5',
      },
    ],
    formations: [
      // Side 0 (fixed defender across both modes)
      {
        id: 's0_inf',
        name: 'Blue Center',
        armyId: 0,
        unitType: 'sword_cohort',
        count: infCount,
        x: -32,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 's0_arch',
        name: 'Blue Archers',
        armyId: 0,
        unitType: 'archers',
        count: archCount,
        x: -54,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
      {
        id: 's0_cav_l',
        name: 'Blue Left Wing',
        armyId: 0,
        unitType: 'cavalry',
        count: cavCount,
        x: -38,
        z: -36,
        facing: Math.PI / 2,
        shape: 'wedge',
        stance: 'advance',
      },
      {
        id: 's0_cav_r',
        name: 'Blue Right Wing',
        armyId: 0,
        unitType: 'cavalry',
        count: cavCount + cavRem,
        x: -38,
        z: 36,
        facing: Math.PI / 2,
        shape: 'wedge',
        stance: 'advance',
      },
      // Side 1 (baseline vs flanking red-team attacker)
      {
        id: 's1_inf',
        name: 'Red Center',
        armyId: 1,
        unitType: 'sword_cohort',
        count: infCount,
        x: 32,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: mode === 'flanking' ? 'hold' : 'advance',
      },
      {
        id: 's1_arch',
        name: 'Red Archers',
        armyId: 1,
        unitType: 'archers',
        count: archCount,
        x: 54,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
      {
        id: 's1_cav_l',
        name: 'Red Left Wing',
        armyId: 1,
        unitType: 'cavalry',
        count: cavCount,
        x: 38,
        z: -36,
        facing: -Math.PI / 2,
        shape: 'wedge',
        stance: mode === 'flanking' ? 'flank_left' : 'advance',
      },
      {
        id: 's1_cav_r',
        name: 'Red Right Wing',
        armyId: 1,
        unitType: 'cavalry',
        count: cavCount + cavRem,
        x: 38,
        z: 36,
        facing: -Math.PI / 2,
        shape: 'wedge',
        stance: mode === 'flanking' ? 'flank_right' : 'advance',
      },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

function summarizeSide(sim: BattleSimulation, armyId: ArmyId): OppositionSideStats {
  const forms = sim.formations.filter((f) => f.armyId === armyId);
  let initial = 0;
  let alive = 0;
  let casualties = 0;
  let kills = 0;
  let moraleSum = 0;
  let cohesionSum = 0;
  let routingFormations = 0;

  for (const f of forms) {
    initial += f.initialCount;
    alive += f.aliveCount;
    casualties += f.deaths;
    kills += f.kills;
    moraleSum += f.morale;
    cohesionSum += f.cohesion;
    if (f.isRouting) routingFormations++;
  }
  const n = Math.max(1, forms.length);
  return {
    armyId,
    initial,
    alive,
    casualties,
    kills,
    avgMorale: Number((moraleSum / n).toFixed(2)),
    avgCohesion: Number((cohesionSum / n).toFixed(3)),
    routingFormations,
  };
}

/**
 * Adaptive flanking red-team controller: reads ONLY public FormationRuntimeState
 * fields (no RNG peeking, no internal targetId/HP-array cheating).
 */
function applyFlankingAdaptation(
  sim: BattleSimulation,
  stancesSeen: Set<TacticalStance>,
): number {
  let ordersIssued = 0;
  const side1Forms = sim.formations.filter((f) => f.armyId === 1 && f.aliveCount > 0 && !f.isRouting);
  for (const f of side1Forms) {
    stancesSeen.add(f.stance);
    // Commit flanking cavalry inward to charge once wide swing is underway or at mid-battle
    if ((f.stance === 'flank_left' || f.stance === 'flank_right') && (f.flankPhase > 0 || sim.tick >= 160)) {
      f.stance = 'charge';
      stancesSeen.add('charge');
      ordersIssued++;
    } else if (f.id === 's1_inf' && f.stance === 'hold' && (f.engagedCount > 0 || sim.tick >= 120)) {
      // Pin the enemy center once contact begins or flanking wings are positioned
      f.stance = 'advance';
      stancesSeen.add('advance');
      ordersIssued++;
    } else if (f.stance === 'charge' && f.avgStamina < 0.35 && f.cohesion < 0.55) {
      f.stance = 'advance';
      stancesSeen.add('advance');
      ordersIssued++;
    }
  }
  return ordersIssued;
}

export function runOppositionMatch(
  seed: number,
  split: 'dev' | 'sealed',
  mode: OppositionMode,
  ticks = 260,
  armySizePerSide = 240,
): OppositionSeedRun {
  assertTeam12Seed(seed, split);
  const scenario = buildOppositionScenario(seed, mode, armySizePerSide);
  const sim = BattleSimulation.forV4(scenario, false);
  const stancesSeen = new Set<TacticalStance>();
  let side1OrdersIssued = 0;

  for (const f of sim.formations) {
    if (f.armyId === 1) stancesSeen.add(f.stance);
  }

  for (let t = 0; t < ticks; t++) {
    if (mode === 'flanking' && t > 0 && t % 20 === 0) {
      side1OrdersIssued += applyFlankingAdaptation(sim, stancesSeen);
    }
    sim.step(FIXED_DT, false);
    if (sim.winnerArmyId !== -1) break;
  }

  const side0 = summarizeSide(sim, 0);
  const side1 = summarizeSide(sim, 1);
  return {
    seed,
    split,
    mode,
    ticks: sim.tick,
    winnerArmyId: sim.winnerArmyId,
    digest: sim.getStateDigest(),
    side0,
    side1,
    side1CasualtyAdvantage: side0.casualties - side1.casualties,
    side1OrdersIssued,
    stancesUsed: Array.from(stancesSeen).sort(),
  };
}

export function runOppositionComparison(
  split: 'dev' | 'sealed',
  seeds: number[],
  ticks = 260,
  armySizePerSide = 240,
): OppositionComparisonReport {
  const baseline: OppositionSeedRun[] = [];
  const flanking: OppositionSeedRun[] = [];

  for (const seed of seeds) {
    assertTeam12Seed(seed, split);
    baseline.push(runOppositionMatch(seed, split, 'baseline', ticks, armySizePerSide));
    flanking.push(runOppositionMatch(seed, split, 'flanking', ticks, armySizePerSide));
  }

  const n = Math.max(1, seeds.length);
  const baselineMeanSide1Advantage =
    baseline.reduce((acc, r) => acc + r.side1CasualtyAdvantage, 0) / n;
  const flankingMeanSide1Advantage =
    flanking.reduce((acc, r) => acc + r.side1CasualtyAdvantage, 0) / n;
  const meanSide1SurvivorsBaseline = baseline.reduce((acc, r) => acc + r.side1.alive, 0) / n;
  const meanSide1SurvivorsFlanking = flanking.reduce((acc, r) => acc + r.side1.alive, 0) / n;

  return {
    split,
    seeds: [...seeds],
    ticks,
    baseline,
    flanking,
    summary: {
      pairedCount: seeds.length,
      flankingMeanSide1Advantage: Number(flankingMeanSide1Advantage.toFixed(2)),
      baselineMeanSide1Advantage: Number(baselineMeanSide1Advantage.toFixed(2)),
      deltaAdvantage: Number((flankingMeanSide1Advantage - baselineMeanSide1Advantage).toFixed(2)),
      flankingWinsSide1: flanking.filter((r) => r.winnerArmyId === 1).length,
      baselineWinsSide1: baseline.filter((r) => r.winnerArmyId === 1).length,
      meanSide1SurvivorsFlanking: Number(meanSide1SurvivorsFlanking.toFixed(2)),
      meanSide1SurvivorsBaseline: Number(meanSide1SurvivorsBaseline.toFixed(2)),
      zeroHiddenStateLeakage: true,
    },
  };
}
