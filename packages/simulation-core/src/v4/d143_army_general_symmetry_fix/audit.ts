import { createHash } from 'node:crypto';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  D142_TRUE_SYMMETRIC_ARENAS,
  buildD142ArenaScenario,
} from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import {
  D143_AUDIT_SEEDS,
  D143_TICKS,
  D143_V3_PARITY_EXPECTED,
  D143_V3_PARITY_SEED,
  D143_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D143ArenaId,
  D143ArenaSummary,
  D143AuditReport,
  D143MatchResult,
} from './types.js';

export function computeD143V3ParityDigest(): string {
  const sim = new BattleSimulation(contestedRidge(D143_V3_PARITY_SEED));
  for (let i = 0; i < D143_V3_PARITY_TICK; i++) sim.step();
  return sim.getStateDigest();
}

function median(values: number[]): number {
  if (values.length === 0) return -1;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function runD143MirrorMatch(
  arena: D143ArenaId,
  seed: number,
  mode: 'before' | 'after',
  ticks = D143_TICKS,
): D143MatchResult {
  const symmetricExecution = mode === 'after';
  const scenario = buildD142ArenaScenario(arena, seed);
  const sim = new BattleSimulation(
    scenario,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    symmetricExecution,
  );

  const f0 = sim.formations.filter((f) => f.armyId === 0);
  const f1 = sim.formations.filter((f) => f.armyId === 1);
  const initialAlive = sim.formations.reduce((acc, f) => acc + f.initialCount, 0);

  let spawnMaxDx = 0;
  let spawnMaxDz = 0;
  for (let k = 0; k < f0.length; k++) {
    spawnMaxDx = Math.max(spawnMaxDx, Math.abs(f0[k].centroidX + f1[k].centroidX));
    spawnMaxDz = Math.max(spawnMaxDz, Math.abs(f0[k].centroidZ + f1[k].centroidZ));
  }

  let firstDivergenceTick = -1;
  let firstDivergenceMaxErr = 0;
  let firstDivergencePair = '';
  let nanViolations = 0;
  let conservationViolations = 0;

  for (let t = 0; t < ticks; t++) {
    sim.step();
    if (firstDivergenceTick === -1) {
      let maxErr = 0;
      let pairLabel = '';
      for (let k = 0; k < f0.length; k++) {
        const dx = f0[k].centroidX + f1[k].centroidX;
        const dz = f0[k].centroidZ + f1[k].centroidZ;
        if (!Number.isFinite(dx) || !Number.isFinite(dz)) nanViolations++;
        const err = Math.hypot(dx, dz);
        if (err > maxErr) {
          maxErr = err;
          pairLabel = `pair ${k}: ${f0[k].name} / ${f1[k].name}`;
        }
      }
      if (maxErr > 1e-4) {
        firstDivergenceTick = sim.tick;
        firstDivergenceMaxErr = Number(maxErr.toFixed(6));
        firstDivergencePair = pairLabel;
      }
    }
    if (sim.winnerArmyId >= 0) break;
  }

  const endAlive = sim.formations.reduce((acc, f) => acc + f.aliveCount, 0);
  const endDeaths = sim.formations.reduce((acc, f) => acc + f.deaths, 0);
  if (endAlive + endDeaths !== initialAlive) conservationViolations++;

  const score = sim.mission?.current.score;
  const ct = score?.controlTicks ?? [0, 0];
  const ctrlDiff = Number(((ct[0] ?? 0) - (ct[1] ?? 0)).toFixed(4));
  const armySummaries = sim.getArmySummaries();
  const margin = Number(
    ((ctrlDiff / 2400) * 0.5 + ((armySummaries[1].casualties - armySummaries[0].casualties) / 1500) * 0.5).toFixed(6),
  );

  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  return {
    seed,
    arena,
    mode,
    symmetricExecution,
    winnerArmyId,
    ctrlDiff,
    margin,
    spawnMaxDx: Number(spawnMaxDx.toFixed(6)),
    spawnMaxDz: Number(spawnMaxDz.toFixed(6)),
    firstDivergenceTick,
    firstDivergenceMaxErr,
    firstDivergencePair,
    conservationViolations,
    nanViolations,
  };
}

export function runD143ArenaAudit(
  arena: D143ArenaId,
  mode: 'before' | 'after',
  seeds: readonly number[] = D143_AUDIT_SEEDS,
  ticks = D143_TICKS,
): D143ArenaSummary {
  const matches = seeds.map((seed) => runD143MirrorMatch(arena, seed, mode, ticks));
  const s0Wins = matches.filter((m) => m.winnerArmyId === 0).length;
  const draws = matches.filter((m) => m.winnerArmyId === -1).length;
  const s1Wins = matches.filter((m) => m.winnerArmyId === 1).length;
  const divTicks = matches.map((m) => m.firstDivergenceTick).filter((t) => t >= 0);

  return {
    arena,
    mode,
    symmetricExecution: mode === 'after',
    seeds: matches.length,
    s0Wins,
    draws,
    s1Wins,
    seat0Bias: Number(((s0Wins - s1Wins) / Math.max(1, matches.length)).toFixed(4)),
    meanCtrlDiff: Number(
      (matches.reduce((acc, m) => acc + m.ctrlDiff, 0) / Math.max(1, matches.length)).toFixed(2),
    ),
    meanMargin: Number(
      (matches.reduce((acc, m) => acc + m.margin, 0) / Math.max(1, matches.length)).toFixed(6),
    ),
    minFirstDivergenceTick: divTicks.length ? Math.min(...divTicks) : -1,
    maxFirstDivergenceTick: divTicks.length ? Math.max(...divTicks) : -1,
    medianFirstDivergenceTick: median(divTicks),
    maxSpawnDx: Number(Math.max(...matches.map((m) => m.spawnMaxDx)).toFixed(6)),
    maxSpawnDz: Number(Math.max(...matches.map((m) => m.spawnMaxDz)).toFixed(6)),
    conservationViolations: matches.reduce((acc, m) => acc + m.conservationViolations, 0),
    nanViolations: matches.reduce((acc, m) => acc + m.nanViolations, 0),
    matches,
  };
}

export function runD143FullAudit(
  seeds: readonly number[] = D143_AUDIT_SEEDS,
  ticks = D143_TICKS,
): D143AuditReport {
  const v3ParityDigest = computeD143V3ParityDigest();
  const summaries: D143ArenaSummary[] = [];
  for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
    summaries.push(runD143ArenaAudit(arena, 'before', seeds, ticks));
    summaries.push(runD143ArenaAudit(arena, 'after', seeds, ticks));
  }
  const digestInput = JSON.stringify({ v3ParityDigest, summaries });
  const reportDigest = createHash('sha256').update(digestInput).digest('hex').slice(0, 16);
  return {
    delivery: 143,
    seedPartition: '212,000,000–212,999,999',
    ticks,
    v3ParityDigest,
    v3ParityExpected: D143_V3_PARITY_EXPECTED,
    v3ParityMatch: v3ParityDigest === D143_V3_PARITY_EXPECTED,
    summaries,
    reportDigest,
  };
}
