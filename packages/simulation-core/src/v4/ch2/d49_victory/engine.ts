import { SurfaceType, type BattlefieldTerrain } from '@battlelab/terrain';
import { SeededRng } from '../../../rng.js';
import { createD49Terrain } from './maps.js';
import {
  assertD49Seed,
  type D49MapSpec,
  type D49PolicyKind,
  type D49RunResult,
  type D49ScoreBreakdown,
  type D49SquadSpec,
  type D49TerminalReason,
  type D49Zone,
} from './types.js';

interface LiveSquad {
  id: string;
  side: 0 | 1;
  role: D49SquadSpec['role'];
  x: number;
  z: number;
  alive: number;
  initial: number;
  speed: number;
  power: number;
  hp: number;
  hpPool: number;
  attackRange: number;
  sightRange: number;
  withdrawn: boolean;
}

const DT = 0.1; // 10 Hz headless simulation tick

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function computeScore(
  side: 0 | 1,
  initial: number,
  alive: number,
  enemyInitial: number,
  enemyAlive: number,
  startingResources: number,
  primaryDone: boolean,
  secondaryDone: boolean,
  map: D49MapSpec,
  withdrawnInOrder: boolean,
  annihilated: boolean,
  wonViaPathA: boolean,
  wonViaPathB: boolean,
): { breakdown: D49ScoreBreakdown; resourcesPreserved: number } {
  const pathA = map.victoryPaths[0];
  const pathB = map.victoryPaths[1];
  const aliveRatio = initial > 0 ? alive / initial : 0;
  const enemyLossRatio = enemyInitial > 0 ? (enemyInitial - enemyAlive) / enemyInitial : 0;

  let objectiveScore = 0;
  let secondaryScore = 0;
  if (wonViaPathA && side === 0) objectiveScore = pathA.bonusScore;
  else if (primaryDone && side === 0) objectiveScore = Math.round(pathA.bonusScore * 0.5);

  if (wonViaPathB && side === 0) secondaryScore = pathB.bonusScore;
  else if (secondaryDone && side === 0) secondaryScore = Math.round(pathB.bonusScore * 0.5);

  const casualtyScore = Math.round(enemyLossRatio * 200);

  let resourceRetention = 0.45 + 0.35 * aliveRatio;
  let preservationScore = Math.round(aliveRatio * map.withdrawal.preservationScoreMax * 0.65);
  let annihilationPenalty = 0;

  if (withdrawnInOrder) {
    resourceRetention = Math.max(resourceRetention, map.withdrawal.orderlyResourceRetention * aliveRatio + 0.15);
    preservationScore = Math.round(aliveRatio * map.withdrawal.preservationScoreMax);
  } else if (annihilated) {
    resourceRetention = map.withdrawal.routResourceRetention;
    preservationScore = 0;
    annihilationPenalty = map.withdrawal.annihilationPenalty;
  }

  const resourcesPreserved = Math.round(startingResources * clamp(resourceRetention, 0, 1));
  const resourceScore = Math.round(resourcesPreserved * 0.5);

  const totalScore =
    objectiveScore +
    secondaryScore +
    casualtyScore +
    preservationScore +
    resourceScore -
    annihilationPenalty;

  return {
    resourcesPreserved,
    breakdown: {
      objectiveScore,
      secondaryScore,
      casualtyScore,
      preservationScore,
      resourceScore,
      annihilationPenalty,
      totalScore,
    },
  };
}

function chooseTarget(
  sq: LiveSquad,
  policy: D49PolicyKind,
  map: D49MapSpec,
  primaryZone: D49Zone | undefined,
  secondaryZones: D49Zone[],
  capturedSecondary: Set<string>,
  enemies: LiveSquad[],
  withdrawZone: D49Zone | undefined,
  forceWithdraw: boolean,
): { x: number; z: number } {
  if (forceWithdraw && withdrawZone) {
    return { x: withdrawZone.x, z: withdrawZone.z };
  }

  if (policy === 'orderly_withdraw' && withdrawZone) {
    const casualtyRatio = sq.initial > 0 ? 1 - sq.alive / sq.initial : 0;
    if (casualtyRatio >= map.withdrawal.recommendedAtCasualtyRatio * 0.65) {
      return { x: withdrawZone.x, z: withdrawZone.z };
    }
  }

  if (policy === 'path_b_disrupt') {
    const uncaptured = secondaryZones.filter((z) => !capturedSecondary.has(z.id));
    if (uncaptured.length > 0) {
      let best = uncaptured[0];
      let bestD = Math.hypot(best.x - sq.x, best.z - sq.z);
      for (const z of uncaptured) {
        const d = Math.hypot(z.x - sq.x, z.z - sq.z);
        if (d < bestD) {
          bestD = d;
          best = z;
        }
      }
      return { x: best.x, z: best.z };
    }
  }

  if (policy === 'fight_to_end') {
    const living = enemies.filter((e) => e.alive > 0 && !e.withdrawn);
    if (living.length > 0) {
      let best = living[0];
      let bestD = Math.hypot(best.x - sq.x, best.z - sq.z);
      for (const e of living) {
        const d = Math.hypot(e.x - sq.x, e.z - sq.z);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      return { x: best.x, z: best.z };
    }
  }

  if (primaryZone) {
    return { x: primaryZone.x, z: primaryZone.z };
  }
  return { x: 0, z: 0 };
}

function stepMove(
  sq: LiveSquad,
  tx: number,
  tz: number,
  terrain: BattlefieldTerrain,
  rng: SeededRng,
): void {
  const dx = tx - sq.x;
  const dz = tz - sq.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1.0) return;

  const jitter = (rng.next() - 0.5) * 0.04;
  const nx = dx / dist + jitter;
  const nz = dz / dist - jitter;
  const nlen = Math.hypot(nx, nz) || 1;
  const ux = nx / nlen;
  const uz = nz / nlen;

  const forest = terrain.getForestCover(sq.x, sq.z);
  const slope = terrain.getDirectionalSlope(sq.x, sq.z, ux, uz);
  const speedScale = clamp(1 - forest * 0.25 - Math.max(0, slope) * 0.35, 0.55, 1.15);
  const stepDist = Math.min(dist, sq.speed * speedScale * DT);

  const candX = clamp(sq.x + ux * stepDist, -terrain.halfW + 10, terrain.halfW - 10);
  const candZ = clamp(sq.z + uz * stepDist, -terrain.halfD + 10, terrain.halfD - 10);

  if (terrain.getSurfaceAt(candX, candZ) !== SurfaceType.DEEP_WATER) {
    sq.x = candX;
    sq.z = candZ;
  } else {
    // Simple lateral slide around deep water
    const slideX = clamp(sq.x - uz * stepDist, -terrain.halfW + 10, terrain.halfW - 10);
    const slideZ = clamp(sq.z + ux * stepDist, -terrain.halfD + 10, terrain.halfD - 10);
    if (terrain.getSurfaceAt(slideX, slideZ) !== SurfaceType.DEEP_WATER) {
      sq.x = slideX;
      sq.z = slideZ;
    }
  }
}

export function runD49Scenario(
  map: D49MapSpec,
  seed: number,
  side0Policy: D49PolicyKind = 'path_a_objective',
  side1Policy: D49PolicyKind = 'path_a_objective',
  providedTerrain?: BattlefieldTerrain,
): D49RunResult {
  const validSeed = assertD49Seed(seed);
  const rng = new SeededRng(validSeed);
  const terrain = providedTerrain ?? createD49Terrain(map);

  const squads: LiveSquad[] = [
    ...map.side0Squads.map((s) => ({
      id: s.id,
      side: 0 as const,
      role: s.role,
      x: s.x,
      z: s.z,
      alive: s.count,
      initial: s.count,
      speed: s.speed,
      power: s.power,
      hp: s.hp,
      hpPool: s.count * s.hp,
      attackRange: s.attackRange,
      sightRange: s.sightRange,
      withdrawn: false,
    })),
    ...map.side1Squads.map((s) => ({
      id: s.id,
      side: 1 as const,
      role: s.role,
      x: s.x,
      z: s.z,
      alive: s.count,
      initial: s.count,
      speed: s.speed,
      power: s.power,
      hp: s.hp,
      hpPool: s.count * s.hp,
      attackRange: s.attackRange,
      sightRange: s.sightRange,
      withdrawn: false,
    })),
  ];

  const primaryZone = map.zones.find((z) => z.kind === 'primary');
  const secondaryZones = map.zones.filter((z) => z.kind === 'secondary' || z.kind === 'supply_cache');
  const withdrawS0 = map.zones.find((z) => z.id === map.withdrawal.side0ZoneId);
  const withdrawS1 = map.zones.find((z) => z.id === map.withdrawal.side1ZoneId);

  const primaryTarget = map.victoryPaths[0].targetValue;
  const secondaryTarget = map.victoryPaths[1].targetValue;

  let primaryProgress = 0;
  const secondaryDwell = new Map<string, number>();
  const capturedSecondary = new Set<string>();

  const side0Initial = map.side0Squads.reduce((sum, s) => sum + s.count, 0);
  const side1Initial = map.side1Squads.reduce((sum, s) => sum + s.count, 0);

  let endTick = 0;
  let winner: 0 | 1 | 'draw' = 'draw';
  let reason: D49TerminalReason = 'draw';
  let victoryPathUsed: string | null = null;
  let withdrawnSide: 0 | 1 | null = null;

  for (let tick = 1; tick <= map.maxTicks; tick++) {
    endTick = tick;

    const s0Live = squads.filter((s) => s.side === 0 && s.alive > 0 && !s.withdrawn);
    const s1Live = squads.filter((s) => s.side === 1 && s.alive > 0 && !s.withdrawn);

    const s0AliveTotal = squads.filter((s) => s.side === 0).reduce((a, b) => a + b.alive, 0);
    const s1AliveTotal = squads.filter((s) => s.side === 1).reduce((a, b) => a + b.alive, 0);
    const s0CasRatio = side0Initial > 0 ? 1 - s0AliveTotal / side0Initial : 1;
    const s1CasRatio = side1Initial > 0 ? 1 - s1AliveTotal / side1Initial : 1;

    const s0ForceWithdraw =
      side0Policy === 'orderly_withdraw' &&
      (s0CasRatio >= map.withdrawal.recommendedAtCasualtyRatio * 0.5 || tick >= Math.floor(map.maxTicks * 0.25));
    const s1ForceWithdraw =
      side1Policy === 'orderly_withdraw' &&
      (s1CasRatio >= map.withdrawal.recommendedAtCasualtyRatio * 0.5 || tick >= Math.floor(map.maxTicks * 0.25));

    // Move squads
    for (const sq of squads) {
      if (sq.alive <= 0 || sq.withdrawn) continue;
      const target = chooseTarget(
        sq,
        sq.side === 0 ? side0Policy : side1Policy,
        map,
        primaryZone,
        secondaryZones,
        capturedSecondary,
        sq.side === 0 ? s1Live : s0Live,
        sq.side === 0 ? withdrawS0 : withdrawS1,
        sq.side === 0 ? s0ForceWithdraw : s1ForceWithdraw,
      );
      stepMove(sq, target.x, target.z, terrain, rng);

      // Check orderly withdrawal exit
      const wZone = sq.side === 0 ? withdrawS0 : withdrawS1;
      const withdrawing = sq.side === 0 ? s0ForceWithdraw : s1ForceWithdraw;
      if (withdrawing && wZone && Math.hypot(sq.x - wZone.x, sq.z - wZone.z) <= wZone.radius) {
        sq.withdrawn = true;
      }
    }

    // Combat resolution (symmetric, terrain-cover-aware, deterministic)
    for (const a of s0Live) {
      if (a.alive <= 0 || a.withdrawn) continue;
      for (const b of s1Live) {
        if (b.alive <= 0 || b.withdrawn) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        const range = Math.max(a.attackRange, b.attackRange);
        if (d <= range) {
          const elevA = terrain.getHeight(a.x, a.z);
          const elevB = terrain.getHeight(b.x, b.z);
          const covA = terrain.getForestCover(a.x, a.z);
          const covB = terrain.getForestCover(b.x, b.z);
          const modA = clamp(1 + (elevA - elevB) * 0.03 - covB * 0.2, 0.65, 1.4);
          const modB = clamp(1 + (elevB - elevA) * 0.03 - covA * 0.2, 0.65, 1.4);

          const dmgToB = a.alive * a.power * modA * DT * (0.9 + rng.next() * 0.2);
          const dmgToA = b.alive * b.power * modB * DT * (0.9 + rng.next() * 0.2);

          b.hpPool = Math.max(0, b.hpPool - dmgToB);
          a.hpPool = Math.max(0, a.hpPool - dmgToA);
          b.alive = Math.ceil(b.hpPool / b.hp);
          a.alive = Math.ceil(a.hpPool / a.hp);
        }
      }
    }

    // Objective progress: primary zone
    if (primaryZone) {
      const s0In = s0Live.some(
        (s) => s.alive > 0 && !s.withdrawn && Math.hypot(s.x - primaryZone.x, s.z - primaryZone.z) <= primaryZone.radius,
      );
      const s1In = s1Live.some(
        (s) => s.alive > 0 && !s.withdrawn && Math.hypot(s.x - primaryZone.x, s.z - primaryZone.z) <= primaryZone.radius,
      );
      if (s0In && !s1In) {
        primaryProgress = Math.min(primaryTarget, primaryProgress + 1);
      } else if (s0In && s1In && s0AliveTotal > s1AliveTotal * 1.1) {
        primaryProgress = Math.min(primaryTarget, primaryProgress + 1);
      }
    }

    // Objective progress: secondary / supply cache zones (Path B)
    for (const z of secondaryZones) {
      if (capturedSecondary.has(z.id)) continue;
      const s0In = s0Live.some(
        (s) => s.alive > 0 && !s.withdrawn && Math.hypot(s.x - z.x, s.z - z.z) <= z.radius,
      );
      if (s0In) {
        const next = (secondaryDwell.get(z.id) ?? 0) + 1;
        secondaryDwell.set(z.id, next);
        if (next >= (z.dwellTicks ?? 20)) {
          capturedSecondary.add(z.id);
        }
      }
    }

    // Terminal checks
    const rem0Field = squads.filter((s) => s.side === 0 && s.alive > 0 && !s.withdrawn).length;
    const rem1Field = squads.filter((s) => s.side === 1 && s.alive > 0 && !s.withdrawn).length;
    const rem0Withdrawn = squads.filter((s) => s.side === 0 && s.alive > 0 && s.withdrawn).length;
    const rem1Withdrawn = squads.filter((s) => s.side === 1 && s.alive > 0 && s.withdrawn).length;

    if (s0ForceWithdraw && rem0Field === 0 && rem0Withdrawn > 0) {
      withdrawnSide = 0;
      winner = 1;
      reason = 'orderly-withdrawal-side0';
      break;
    }
    if (s1ForceWithdraw && rem1Field === 0 && rem1Withdrawn > 0) {
      withdrawnSide = 1;
      winner = 0;
      reason = 'orderly-withdrawal-side1';
      break;
    }
    if (primaryProgress >= primaryTarget) {
      winner = 0;
      reason = 'victory-path-a';
      victoryPathUsed = map.victoryPaths[0].id;
      break;
    }
    if (capturedSecondary.size >= secondaryTarget) {
      winner = 0;
      reason = 'victory-path-b';
      victoryPathUsed = map.victoryPaths[1].id;
      break;
    }
    if (s0AliveTotal === 0) {
      winner = 1;
      reason = 'annihilation-side0';
      break;
    }
    if (s1AliveTotal === 0) {
      winner = 0;
      reason = 'annihilation-side1';
      break;
    }
  }

  const side0Alive = squads.filter((s) => s.side === 0).reduce((a, b) => a + b.alive, 0);
  const side1Alive = squads.filter((s) => s.side === 1).reduce((a, b) => a + b.alive, 0);

  const s0ScoreRes = computeScore(
    0,
    side0Initial,
    side0Alive,
    side1Initial,
    side1Alive,
    map.side0Resources,
    primaryProgress >= primaryTarget,
    capturedSecondary.size >= secondaryTarget,
    map,
    withdrawnSide === 0,
    reason === 'annihilation-side0',
    reason === 'victory-path-a',
    reason === 'victory-path-b',
  );
  const s1ScoreRes = computeScore(
    1,
    side1Initial,
    side1Alive,
    side0Initial,
    side0Alive,
    map.side1Resources,
    false,
    false,
    map,
    withdrawnSide === 1,
    reason === 'annihilation-side1',
    false,
    false,
  );

  if (reason === 'draw') {
    if (s0ScoreRes.breakdown.totalScore > s1ScoreRes.breakdown.totalScore) {
      winner = 0;
      reason = 'time-expired-score';
    } else if (s1ScoreRes.breakdown.totalScore > s0ScoreRes.breakdown.totalScore) {
      winner = 1;
      reason = 'time-expired-score';
    }
  }

  const digestPayload = [
    map.id,
    validSeed,
    side0Policy,
    side1Policy,
    endTick,
    winner,
    reason,
    victoryPathUsed ?? 'none',
    side0Alive,
    side1Alive,
    primaryProgress,
    capturedSecondary.size,
    s0ScoreRes.breakdown.totalScore,
    s1ScoreRes.breakdown.totalScore,
    ...squads.map((s) => `${s.id}:${s.alive}:${s.x.toFixed(2)}:${s.z.toFixed(2)}:${s.withdrawn ? 1 : 0}`),
  ].join('|');

  return {
    mapId: map.id,
    archetype: map.archetype,
    seed: validSeed,
    side0Policy,
    side1Policy,
    winner,
    reason,
    victoryPathUsed,
    endTick,
    totalRepresented: side0Initial + side1Initial,
    side0Initial,
    side0Alive,
    side1Initial,
    side1Alive,
    side0ResourcesPreserved: s0ScoreRes.resourcesPreserved,
    side1ResourcesPreserved: s1ScoreRes.resourcesPreserved,
    side0Score: s0ScoreRes.breakdown,
    side1Score: s1ScoreRes.breakdown,
    primaryProgress,
    primaryTarget,
    secondaryProgress: capturedSecondary.size,
    secondaryTarget,
    withdrawnSide,
    digest: fnv1a(digestPayload),
  };
}
